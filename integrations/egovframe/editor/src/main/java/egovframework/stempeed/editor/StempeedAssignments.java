// SPDX-License-Identifier: Apache-2.0
package egovframework.stempeed.editor;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.ObjectReader;
import com.fasterxml.jackson.databind.ObjectWriter;
import egovframework.com.cmm.LoginVO;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import javax.sql.DataSource;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@ConditionalOnProperty(name = "stempeed.editor.enabled", havingValue = "true")
@RequestMapping(path = "/stempeed/assignments", produces = MediaType.APPLICATION_JSON_VALUE)
public class StempeedAssignments {
    private static final int MAX_ROWS = 1000;
    private static final int MAX_BODY = 1024 * 1024;
    private static final long MAX_ID = 9_007_199_254_740_991L;

    @JsonInclude(JsonInclude.Include.ALWAYS)
    public record Assignment(long id, String taskName, Integer estimatedHours, String version) {}
    public record AssignmentList(List<Assignment> rows) {}
    record Actor(String assigneeId, boolean admin) {}
    record Change(long id, String taskName, Integer estimatedHours, long version) {}
    private record Revision(String owner, long version) {}

    private final JdbcTemplate jdbc;
    private final StempeedCatalogVersions versions;
    private final TransactionTemplate transactions;
    private final ObjectReader readJson;
    private final ObjectWriter writeJson;

    public StempeedAssignments(DataSource source, ObjectMapper mapper,
            @Qualifier("txManager") PlatformTransactionManager transactionManager, StempeedCatalogVersions versions) {
        jdbc = new JdbcTemplate(source);
        this.versions = versions;
        transactions = new TransactionTemplate(transactionManager);
        readJson = mapper.readerFor(JsonNode.class)
                .with(JsonParser.Feature.STRICT_DUPLICATE_DETECTION)
                .with(DeserializationFeature.FAIL_ON_TRAILING_TOKENS);
        writeJson = mapper.writerFor(AssignmentList.class);
    }

    @GetMapping
    public ResponseEntity<byte[]> get() throws JsonProcessingException {
        return reply(readAssignments(authenticatedActor()));
    }

    @PatchMapping(consumes = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<byte[]> patch(HttpServletRequest request) throws IOException {
        Actor actor = authenticatedActor();
        byte[] requestBody = request.getInputStream().readNBytes(MAX_BODY + 1);
        if (requestBody.length > MAX_BODY) throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE);
        List<Change> changes = parseChanges(requestBody);
        return reply(saveAssignments(actor, changes));
    }

    List<Assignment> readAssignments(Actor actor) {
        List<Assignment> rows = jdbc.query("""
                SELECT ASSIGNMENT_ID, TASK_NAME, ESTIMATED_HOURS, STEMPEED_VERSION
                FROM STEMPEED_ASSIGNMENT WHERE (? = TRUE OR ASSIGNEE_ID = ?)
                ORDER BY ASSIGNMENT_ID FETCH FIRST 1001 ROWS ONLY
                """, (result, index) -> new Assignment(result.getLong("ASSIGNMENT_ID"),
                result.getString("TASK_NAME"), result.getObject("ESTIMATED_HOURS", Integer.class),
                versions.wire(result.getLong("STEMPEED_VERSION"))), actor.admin(), actor.assigneeId());
        if (rows.size() > MAX_ROWS) throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE);
        return rows;
    }

    List<Assignment> saveAssignments(Actor actor, List<Change> changes) {
        return transactions.execute(status -> {
            List<Assignment> confirmed = new ArrayList<>();
            // Apply a deterministic order for overlapping batches. Any late failure rolls back the entire batch.
            for (Change row : changes.stream().sorted(Comparator.comparingLong(Change::id)).toList()) {
                long stored = versions.stored(row.version());
                int written = jdbc.update("""
                        UPDATE STEMPEED_ASSIGNMENT
                        SET TASK_NAME = ?, ESTIMATED_HOURS = ?, STEMPEED_VERSION = STEMPEED_VERSION + 1
                        WHERE ASSIGNMENT_ID = ? AND STEMPEED_VERSION = ? AND STEMPEED_VERSION < ?
                          AND (? = TRUE OR ASSIGNEE_ID = ?)
                        """, row.taskName(), row.estimatedHours(), row.id(), stored, versions.maxStored(),
                        actor.admin(), actor.assigneeId());
                if (written == 0) {
                    Revision current = jdbc.query(
                            "SELECT ASSIGNEE_ID, STEMPEED_VERSION FROM STEMPEED_ASSIGNMENT WHERE ASSIGNMENT_ID = ?",
                            result -> result.next() ? new Revision(result.getString(1), result.getLong(2)) : null, row.id());
                    if (current == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
                    if (!actor.admin() && !actor.assigneeId().equals(current.owner())) {
                        throw new ResponseStatusException(HttpStatus.FORBIDDEN);
                    }
                    if (stored == versions.maxStored() && stored == current.version()) {
                        throw new ResponseStatusException(HttpStatus.CONFLICT, "Row version exhausted");
                    }
                    throw new ResponseStatusException(HttpStatus.PRECONDITION_FAILED);
                }
                confirmed.add(new Assignment(row.id(), row.taskName(), row.estimatedHours(), versions.wire(stored + 1)));
            }
            return List.copyOf(confirmed);
        });
    }

    List<Change> parseChanges(byte[] bytes) {
        JsonNode input;
        try {
            input = readJson.readValue(bytes);
        } catch (IOException error) {
            throw invalid();
        }
        if (input == null || !input.isObject() || input.size() != 1) throw invalid();
        JsonNode rows = input.get("changes");
        if (rows == null || !rows.isArray() || rows.isEmpty() || rows.size() > MAX_ROWS) throw invalid();
        List<Change> changes = new ArrayList<>();
        var ids = new HashSet<Long>();
        for (JsonNode row : rows) {
            if (!row.isObject() || row.size() != 4) throw invalid();
            JsonNode id = row.path("id");
            JsonNode name = row.path("taskName");
            JsonNode hours = row.path("estimatedHours");
            JsonNode version = row.path("version");
            if (!id.isIntegralNumber() || !id.canConvertToLong() || id.longValue() < 1 || id.longValue() > MAX_ID
                    || !ids.add(id.longValue()) || !name.isTextual() || !validName(name.textValue())
                    || (!hours.isNull() && (!hours.isIntegralNumber() || !hours.canConvertToInt()
                    || hours.intValue() < 0 || hours.intValue() > 999))
                    || !version.isTextual() || !version.textValue().matches("(?:0|[1-9][0-9]{0,18})")) throw invalid();
            try {
                changes.add(new Change(id.longValue(), name.textValue(), hours.isNull() ? null : hours.intValue(),
                        Long.parseLong(version.textValue())));
            } catch (NumberFormatException error) {
                throw invalid();
            }
        }
        return changes;
    }

    private ResponseEntity<byte[]> reply(List<Assignment> rows) throws JsonProcessingException {
        // Keep the exact text across the official MVC converter's HTML escaping.
        return ResponseEntity.ok().contentType(MediaType.APPLICATION_JSON).cacheControl(CacheControl.noStore())
                .body(writeJson.writeValueAsBytes(new AssignmentList(rows)));
    }

    private static boolean validName(String value) {
        return value.length() <= 80
                && !value.codePoints().allMatch(code -> Character.isWhitespace(code)
                || Character.isSpaceChar(code) || code == 0xfeff)
                && value.codePoints().noneMatch(code -> code >= Character.MIN_SURROGATE && code <= Character.MAX_SURROGATE);
    }

    private static Actor authenticatedActor() {
        var authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication == null || !authentication.isAuthenticated() || !(authentication.getPrincipal() instanceof LoginVO user)
                || user.getUniqId() == null || user.getUniqId().isBlank()) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        }
        boolean admin = authentication.getAuthorities().stream().anyMatch(authority -> "ROLE_ADMIN".equals(authority.getAuthority()));
        return new Actor(user.getUniqId(), admin);
    }

    private static ResponseStatusException invalid() {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST);
    }
}
