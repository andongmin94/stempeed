// SPDX-License-Identifier: Apache-2.0
package egovframework.stempeed.editor;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import com.fasterxml.jackson.databind.ObjectMapper;
import egovframework.com.cmm.LoginVO;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.embedded.EmbeddedDatabase;
import org.springframework.jdbc.datasource.embedded.EmbeddedDatabaseBuilder;
import org.springframework.jdbc.datasource.embedded.EmbeddedDatabaseType;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.server.ResponseStatusException;

class StempeedAssignmentsTest {
    private static final StempeedAssignments.Actor USER = new StempeedAssignments.Actor("USRCNFRM_00000000001", false);
    private static final StempeedAssignments.Actor ADMIN = new StempeedAssignments.Actor("USRCNFRM_00000000000", true);
    private final ObjectMapper mapper = new ObjectMapper();
    private EmbeddedDatabase database;
    private StempeedAssignments assignments;

    @BeforeEach
    void setUp() {
        database = new EmbeddedDatabaseBuilder().generateUniqueName(true).setType(EmbeddedDatabaseType.HSQL)
                .setScriptEncoding("UTF-8").addScript("classpath:/db/shtdb.sql")
                .addScript("classpath:/stempeed-article-editor-migration.sql")
                .addScript("classpath:/stempeed-assignment-seed.sql").build();
        assignments = new StempeedAssignments(database, mapper, new DataSourceTransactionManager(database),
                new StempeedCatalogVersions(0));
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
        database.shutdown();
    }

    @Test
    void realHttpDtoProjectsOnlyAuthorizedRowsAndPreservesText() throws Exception {
        assertEquals(HttpStatus.UNAUTHORIZED, assertThrows(ResponseStatusException.class,
                assignments::get).getStatusCode());
        use(USER);
        var read = mapper.readTree(assignments.get().getBody()).get("rows");
        assertEquals(2, read.size());
        assertEquals(4, read.get(0).size());
        assertEquals(1, read.get(0).path("id").asInt());
        assertEquals(true, read.get(1).path("estimatedHours").isNull());
        String body = """
                {"changes":[{"id":2,"taskName":"공공 업무 <>&","estimatedHours":0,"version":"0"},
                {"id":1,"taskName":" 첫 업무 ","estimatedHours":null,"version":"0"}]}""";
        var request = new MockHttpServletRequest();
        request.setContent(body.getBytes(StandardCharsets.UTF_8));
        var response = mapper.readTree(assignments.patch(request).getBody()).get("rows");
        assertEquals(" 첫 업무 ", response.get(0).path("taskName").asText());
        assertEquals("공공 업무 <>&", response.get(1).path("taskName").asText());
        assertEquals("1", response.get(1).path("version").asText());
        assertEquals(response, mapper.readTree(assignments.get().getBody()).get("rows"));
        use(ADMIN);
        assertEquals(3, mapper.readTree(assignments.get().getBody()).get("rows").size());
    }

    @Test
    void deniedOrStaleSecondRowRollsBackEarlierWrites() {
        var original = assignments.readAssignments(ADMIN);
        denied(HttpStatus.FORBIDDEN, USER, change(1, 0), change(3, 0));
        denied(HttpStatus.PRECONDITION_FAILED, USER, change(1, 0), change(2, 1));
        denied(HttpStatus.NOT_FOUND, USER, change(1, 0), change(50, 0));
        assertEquals(original, assignments.readAssignments(ADMIN));
        assertEquals("1", assignments.saveAssignments(ADMIN, List.of(change(2, 0), change(3, 0))).get(1).version());
    }

    @Test
    void restoredAssignmentsRejectAbandonedVersionAfterCounterRepeatsAndRollBackBatch() {
        var abandoned = new StempeedCatalogVersions(1);
        var active = new StempeedCatalogVersions(2);
        assignments = new StempeedAssignments(database, mapper, new DataSourceTransactionManager(database), active);
        assertEquals(active.wire(1), assignments.saveAssignments(USER,
                List.of(change(2, Long.parseLong(active.wire(0))))).get(0).version());
        var current = assignments.readAssignments(USER);
        denied(HttpStatus.PRECONDITION_FAILED, USER, change(1, Long.parseLong(active.wire(0))),
                change(2, Long.parseLong(abandoned.wire(1))));
        assertEquals(current, assignments.readAssignments(USER));
    }

    @Test
    void fileCounterExhaustionRollsBackEarlierBatchWritesAndKeepsTokenInRange() {
        var versions = new StempeedCatalogVersions(1);
        assignments = new StempeedAssignments(database, mapper, new DataSourceTransactionManager(database), versions);
        var jdbc = new JdbcTemplate(database);
        StempeedCatalogVersions.constrainFileCounters(jdbc);
        jdbc.update("UPDATE STEMPEED_ASSIGNMENT SET STEMPEED_VERSION = ? WHERE ASSIGNMENT_ID = 2",
                versions.maxStored() - 1);
        long beforeLast = Long.parseLong(versions.wire(versions.maxStored() - 1));
        var finalSave = assignments.saveAssignments(USER, List.of(change(2, beforeLast))).get(0);
        assertEquals(versions.wire(versions.maxStored()), finalSave.version());
        var rows = assignments.readAssignments(USER);
        denied(HttpStatus.CONFLICT, USER, change(1, Long.parseLong(versions.wire(0))), change(2, Long.parseLong(finalSave.version())));
        assertEquals(rows, assignments.readAssignments(USER));
    }

    @Test
    void twoSameVersionBatchesHaveOneWinnerAndCannotPartiallyCommit() throws Exception {
        var barrier = new CyclicBarrier(2);
        var threads = Executors.newFixedThreadPool(2);
        try {
            var first = threads.submit(contender(barrier, "first"));
            var second = threads.submit(contender(barrier, "second"));
            var results = List.of(first.get(10, TimeUnit.SECONDS), second.get(10, TimeUnit.SECONDS));
            assertEquals(1, results.stream().filter(code -> code == HttpStatus.OK).count());
            assertEquals(1, results.stream().filter(code -> code == HttpStatus.PRECONDITION_FAILED).count());
            String winner = results.get(0) == HttpStatus.OK ? "first" : "second";
            assertEquals(List.of(new StempeedAssignments.Assignment(1, winner, 2, "1"),
                    new StempeedAssignments.Assignment(2, winner, null, "1")), assignments.readAssignments(USER));
        } finally {
            threads.shutdownNow();
        }
    }

    @Test
    void validatesAllRowsAndExactVersionBoundariesBeforeWriting() {
        String valid = """
                {"id":1,"taskName":"valid","estimatedHours":0,"version":"0"}""";
        for (String row : List.of(
                valid,
                valid.replace("\"valid\"", "\" \""),
                valid.replace("\"valid\"", "\"" + "🧾".repeat(41) + "\""),
                valid.replace("\"estimatedHours\":0", "\"estimatedHours\":0.25"),
                valid.replace("\"estimatedHours\":0", "\"estimatedHours\":1000"),
                valid.replace("\"version\":\"0\"", "\"version\":\"9223372036854775808\""),
                valid.replace("\"version\":\"0\"", "\"version\":0"),
                valid.replace("\"id\":1", "\"id\":9007199254740992"),
                valid.replace("\"version\":\"0\"", "\"version\":\"0\",\"extra\":1"))) {
            String json = "{\"changes\":[" + (row.equals(valid) ? valid + "," : "") + row + "]}";
            assertEquals(HttpStatus.BAD_REQUEST, assertThrows(ResponseStatusException.class,
                    () -> assignments.parseChanges(json.getBytes(StandardCharsets.UTF_8))).getStatusCode());
        }
        assertEquals("0", assignments.readAssignments(USER).get(0).version());
    }

    @Test
    void realLoadSeedCanBeReadAndSavedAtGridScaleWithoutSilentTruncation() {
        var load = new ResourceDatabasePopulator(new ClassPathResource("stempeed-assignment-load-seed.sql"));
        load.setSqlScriptEncoding("UTF-8");
        load.execute(database);
        var initial = assignments.readAssignments(ADMIN);
        assertEquals(243, initial.size());
        assertEquals(2, assignments.readAssignments(USER).size());
        assertEquals(1239, initial.get(initial.size() - 1).id());
        List<StempeedAssignments.Change> changes = initial.stream()
                .map(row -> new StempeedAssignments.Change(row.id(), row.taskName(), 17, 0)).toList();
        assertEquals(243, assignments.saveAssignments(ADMIN, changes).size());
        assertEquals("1", assignments.readAssignments(ADMIN).get(242).version());

        var jdbc = new JdbcTemplate(database);
        for (int offset : List.of(2000, 4000, 6000, 8000)) {
            jdbc.update("""
                    INSERT INTO STEMPEED_ASSIGNMENT (ASSIGNMENT_ID, ASSIGNEE_ID, TASK_NAME)
                    SELECT ASSIGNMENT_ID + ?, ASSIGNEE_ID, TASK_NAME FROM STEMPEED_ASSIGNMENT
                    WHERE ASSIGNMENT_ID BETWEEN 1000 AND 1239
                    """, offset);
        }
        assertEquals(HttpStatus.PAYLOAD_TOO_LARGE, assertThrows(ResponseStatusException.class,
                () -> assignments.readAssignments(ADMIN)).getStatusCode());
        assertEquals(2, assignments.readAssignments(USER).size());
    }

    private static StempeedAssignments.Change change(long id, long version) {
        return new StempeedAssignments.Change(id, "edited", 42, version);
    }

    private void denied(HttpStatus status, StempeedAssignments.Actor actor, StempeedAssignments.Change... changes) {
        assertEquals(status, assertThrows(ResponseStatusException.class,
                () -> assignments.saveAssignments(actor, List.of(changes))).getStatusCode());
    }

    private Callable<HttpStatus> contender(CyclicBarrier barrier, String title) {
        return () -> {
            barrier.await(5, TimeUnit.SECONDS);
            try {
                assignments.saveAssignments(USER, List.of(new StempeedAssignments.Change(1, title, 2, 0),
                        new StempeedAssignments.Change(2, title, null, 0)));
                return HttpStatus.OK;
            } catch (ResponseStatusException error) {
                return HttpStatus.valueOf(error.getStatusCode().value());
            }
        };
    }

    private static void use(StempeedAssignments.Actor actor) {
        var user = new LoginVO();
        user.setUniqId(actor.assigneeId());
        String role = actor.admin() ? "ROLE_ADMIN" : "ROLE_USER";
        SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(
                user, null, List.of(new SimpleGrantedAuthority(role))));
    }
}
