// SPDX-License-Identifier: Apache-2.0
package egovframework.stempeed.editor;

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
import java.util.Collections;
import java.util.regex.Pattern;
import javax.sql.DataSource;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@ConditionalOnProperty(name = "stempeed.editor.enabled", havingValue = "true")
@RequestMapping(path = "/stempeed/articles/{boardId}/{articleId}", produces = MediaType.APPLICATION_JSON_VALUE)
public class StempeedArticleEditor {
    private static final Pattern BOARD_ID = Pattern.compile("[A-Za-z0-9_-]{1,64}");
    private static final Pattern ARTICLE_ID = Pattern.compile("[1-9][0-9]{0,15}");
    private static final Pattern VERSION = Pattern.compile("\"(0|[1-9][0-9]{0,18})\"");
    private static final int MAX_REQUEST_BYTES = 32 * 1024;
    private static final long MAX_ARTICLE_ID = 9_007_199_254_740_991L;

    private final StempeedArticleStore store;
    private final ObjectReader readJson;
    private final ObjectWriter writeJson;

    public StempeedArticleEditor(DataSource dataSource, ObjectMapper mapper, StempeedCatalogVersions versions) {
        store = new StempeedArticleStore(new JdbcTemplate(dataSource), versions);
        readJson = mapper.readerFor(JsonNode.class)
                .with(JsonParser.Feature.STRICT_DUPLICATE_DETECTION)
                .with(DeserializationFeature.FAIL_ON_TRAILING_TOKENS);
        writeJson = mapper.writerFor(StempeedArticleStore.Article.class);
    }

    @GetMapping
    public ResponseEntity<byte[]> get(@PathVariable("boardId") String boardId, @PathVariable("articleId") String articleId)
            throws JsonProcessingException {
        StempeedArticleStore.Actor actor = authenticatedActor();
        return reply(store.read(key(boardId, articleId), actor));
    }

    @PatchMapping(consumes = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<byte[]> patch(@PathVariable("boardId") String boardId, @PathVariable("articleId") String articleId,
            HttpServletRequest request) throws IOException {
        StempeedArticleStore.Actor actor = authenticatedActor();
        StempeedArticleStore.Key key = key(boardId, articleId);
        long version = expectedVersion(request);
        byte[] bytes = request.getInputStream().readNBytes(MAX_REQUEST_BYTES + 1);
        if (bytes.length > MAX_REQUEST_BYTES) {
            throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE);
        }
        JsonNode patch;
        try {
            patch = readJson.readValue(bytes);
        } catch (IOException error) {
            throw invalidRequest();
        }
        if (patch == null || !patch.isObject() || patch.size() != 2) {
            throw invalidRequest();
        }
        return reply(store.patch(key, actor, version, text(patch.get("title"), 100), text(patch.get("body"), 4000)));
    }

    private ResponseEntity<byte[]> reply(StempeedArticleStore.Article article) throws JsonProcessingException {
        // The official MVC converter transforms punctuation into HTML entities. This JSON endpoint preserves text.
        return ResponseEntity.ok()
                .contentType(MediaType.APPLICATION_JSON)
                .cacheControl(CacheControl.noStore())
                .eTag("\"" + article.version() + "\"")
                .body(writeJson.writeValueAsBytes(article));
    }

    private static StempeedArticleStore.Actor authenticatedActor() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null || !auth.isAuthenticated() || !(auth.getPrincipal() instanceof LoginVO user)
                || user.getUniqId() == null || user.getUniqId().isBlank()) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        }
        boolean admin = auth.getAuthorities().stream().anyMatch(authority -> "ROLE_ADMIN".equals(authority.getAuthority()));
        return new StempeedArticleStore.Actor(user.getUniqId(), admin);
    }

    private static StempeedArticleStore.Key key(String boardId, String articleId) {
        if (!BOARD_ID.matcher(boardId).matches() || !ARTICLE_ID.matcher(articleId).matches()) {
            throw invalidRequest();
        }
        long id = Long.parseLong(articleId);
        if (id > MAX_ARTICLE_ID) {
            throw invalidRequest();
        }
        return new StempeedArticleStore.Key(boardId, id);
    }

    private static long expectedVersion(HttpServletRequest request) {
        var headers = Collections.list(request.getHeaders(HttpHeaders.IF_MATCH));
        if (headers.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.PRECONDITION_REQUIRED);
        }
        var match = VERSION.matcher(headers.get(0));
        if (headers.size() != 1 || !match.matches()) {
            throw invalidRequest();
        }
        try {
            return Long.parseLong(match.group(1));
        } catch (NumberFormatException error) {
            throw invalidRequest();
        }
    }

    private static String text(JsonNode node, int limit) {
        if (node == null || !node.isTextual()) {
            throw invalidRequest();
        }
        String value = node.textValue();
        if (value.length() > limit || value.codePoints().allMatch(code -> Character.isWhitespace(code)
                || Character.isSpaceChar(code) || code == 0xfeff)
                || value.codePoints().anyMatch(code -> code >= Character.MIN_SURROGATE && code <= Character.MAX_SURROGATE)) {
            throw invalidRequest();
        }
        return value;
    }

    private static ResponseStatusException invalidRequest() {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST);
    }
}
