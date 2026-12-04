// SPDX-License-Identifier: Apache-2.0
package egovframework.stempeed.editor;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import com.fasterxml.jackson.databind.ObjectMapper;
import egovframework.com.cmm.LoginVO;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.embedded.EmbeddedDatabase;
import org.springframework.jdbc.datasource.embedded.EmbeddedDatabaseBuilder;
import org.springframework.jdbc.datasource.embedded.EmbeddedDatabaseType;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.server.ResponseStatusException;

class StempeedArticleEditorTest {
    private static final StempeedArticleStore.Key KEY = new StempeedArticleStore.Key("BBSMSTR_AAAAAAAAAAAA", 90_000_001);
    private static final StempeedArticleStore.Actor OWNER = new StempeedArticleStore.Actor("USRCNFRM_00000000001", false);
    private static final StempeedArticleStore.Actor ADMIN = new StempeedArticleStore.Actor("USRCNFRM_00000000000", true);
    private static final StempeedArticleStore.Actor STRANGER = new StempeedArticleStore.Actor("USRCNFRM_UNKNOWN", false);
    private static final StempeedCatalogVersions MEMORY = new StempeedCatalogVersions(0);

    private EmbeddedDatabase database;
    private JdbcTemplate jdbc;
    private StempeedArticleStore store;

    @BeforeEach
    void startDatabase() {
        database = new EmbeddedDatabaseBuilder().generateUniqueName(true).setType(EmbeddedDatabaseType.HSQL)
                .setScriptEncoding("UTF-8").addScript("classpath:/db/shtdb.sql")
                .addScript("classpath:/stempeed-article-editor-migration.sql").build();
        jdbc = new JdbcTemplate(database);
        store = new StempeedArticleStore(jdbc, MEMORY);
        jdbc.update("""
                INSERT INTO LETTNBBS (NTT_ID, BBS_ID, NTT_SJ, NTT_CN, USE_AT, NTCE_BGNDE, NTCE_ENDDE, NTCR_ID,
                  NTCR_NM, PASSWORD, ATCH_FILE_ID, FRST_REGIST_PNTTM, FRST_REGISTER_ID, LAST_UPDUSR_ID, RDCNT)
                VALUES (?, ?, 'Original title', 'Original body', 'Y', '20260101', '20261231', 'synthetic',
                  'Synthetic fixture', 'fixture-placeholder', 'FILE_000000000000001', CURRENT_TIMESTAMP, ?, 'staged', 5)
                """, KEY.articleId(), KEY.boardId(), OWNER.authorId());
    }

    @AfterEach
    void closeDatabase() {
        SecurityContextHolder.clearContext();
        database.shutdown();
    }

    @Test
    void editorChangesOnlyTitleBodyAndRevisionAndReturnsExactJsonText() throws Exception {
        Map<String, Object> before = otherFields();
        LoginVO principal = new LoginVO();
        principal.setUniqId(OWNER.authorId());
        SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(
                principal, null, List.of(new SimpleGrantedAuthority("ROLE_USER"))));
        var mapper = new ObjectMapper();
        var editor = new StempeedArticleEditor(database, mapper, MEMORY);
        String title = "  한글 \"<제목>\" 🧾  ";
        String body = " 줄바꿈\n<&> 및 따옴표 ' 유지 ";
        var request = new MockHttpServletRequest();
        request.addHeader(HttpHeaders.IF_MATCH, "\"0\"");
        request.setContent(mapper.writeValueAsBytes(Map.of("title", title, "body", body)));

        var response = editor.patch(KEY.boardId(), Long.toString(KEY.articleId()), request);
        assertEquals(HttpStatus.OK, response.getStatusCode());
        assertEquals("\"1\"", response.getHeaders().getETag());
        var expected = mapper.readTree(mapper.writeValueAsBytes(Map.of("boardId", KEY.boardId(), "articleId", KEY.articleId(),
                "title", title, "body", body, "version", "1")));
        assertEquals(expected, mapper.readTree(response.getBody()));
        assertEquals(expected, mapper.readTree(editor.get(KEY.boardId(), Long.toString(KEY.articleId())).getBody()));
        assertEquals(before, otherFields());
    }

    @Test
    void accessAndVersionChecksApplyAtTheSameRecord() {
        assertEquals("0", store.read(KEY, OWNER).version());
        assertEquals(HttpStatus.FORBIDDEN, assertThrows(ResponseStatusException.class, () -> store.read(KEY, STRANGER)).getStatusCode());
        assertEquals(HttpStatus.FORBIDDEN, assertThrows(ResponseStatusException.class,
                () -> store.patch(KEY, STRANGER, 0, "Denied title", "Denied body")).getStatusCode());
        var missing = new StempeedArticleStore.Key(KEY.boardId(), 9000);
        assertEquals(HttpStatus.NOT_FOUND, assertThrows(ResponseStatusException.class,
                () -> store.patch(missing, ADMIN, 0, "Missing title", "Missing body")).getStatusCode());
        assertEquals("1", store.patch(KEY, ADMIN, 0, "Admin title", "Admin body").version());
        assertEquals(HttpStatus.PRECONDITION_FAILED, assertThrows(ResponseStatusException.class,
                () -> store.patch(KEY, OWNER, 0, "Stale title", "Stale body")).getStatusCode());
        assertEquals("Admin title", store.read(KEY, OWNER).title());
    }

    @Test
    void twoUpdatesWithTheSameVersionProduceOneWinner() throws Exception {
        var barrier = new CyclicBarrier(2);
        var threads = Executors.newFixedThreadPool(2);
        try {
            var first = threads.submit(contender(barrier, "First"));
            var second = threads.submit(contender(barrier, "Second"));
            var statuses = List.of(first.get(10, TimeUnit.SECONDS), second.get(10, TimeUnit.SECONDS));
            assertEquals(1, statuses.stream().filter(status -> status == HttpStatus.OK).count());
            assertEquals(1, statuses.stream().filter(status -> status == HttpStatus.PRECONDITION_FAILED).count());
            String winner = statuses.get(0) == HttpStatus.OK ? "First" : "Second";
            assertEquals(new StempeedArticleStore.Article(KEY.boardId(), KEY.articleId(), winner + " title",
                    winner + " body", "1"), store.read(KEY, OWNER));
        } finally {
            threads.shutdownNow();
        }
    }

    @Test
    void legacyContentUpdateInvalidatesVersionButReadCountDoesNot() {
        jdbc.update("UPDATE LETTNBBS SET RDCNT = RDCNT + 1 WHERE BBS_ID = ? AND NTT_ID = ?", KEY.boardId(), KEY.articleId());
        assertEquals("0", store.read(KEY, OWNER).version());
        jdbc.update("UPDATE LETTNBBS SET NTT_SJ = ? WHERE BBS_ID = ? AND NTT_ID = ?", "Legacy title", KEY.boardId(), KEY.articleId());
        assertEquals("1", store.read(KEY, OWNER).version());
        assertEquals(HttpStatus.PRECONDITION_FAILED, assertThrows(ResponseStatusException.class,
                () -> store.patch(KEY, OWNER, 0, "Stale title", "Stale body")).getStatusCode());
        assertEquals("Legacy title", store.read(KEY, OWNER).title());
    }

    @Test
    void restoredArticleRejectsOldVersionsEvenWhenTheStoredCounterRepeats() {
        var abandoned = new StempeedCatalogVersions(1);
        var active = new StempeedCatalogVersions(2);
        var restored = new StempeedArticleStore(jdbc, active);
        var saved = restored.patch(KEY, OWNER, Long.parseLong(active.wire(0)), "Restored title", "Restored body");
        assertEquals(active.wire(1), saved.version());
        for (String oldVersion : List.of(MEMORY.wire(1), abandoned.wire(1))) {
            assertEquals(HttpStatus.PRECONDITION_FAILED, assertThrows(ResponseStatusException.class, () ->
                    restored.patch(KEY, OWNER, Long.parseLong(oldVersion), "Abandoned title", "Abandoned body")).getStatusCode());
        }
        assertEquals(saved, restored.read(KEY, OWNER));
    }

    @Test
    void fileCounterExhaustionRejectsBothEditorAndLegacyTriggerWrites() {
        var versions = new StempeedCatalogVersions(1);
        StempeedCatalogVersions.constrainFileCounters(jdbc);
        StempeedCatalogVersions.constrainFileCounters(jdbc);
        var editor = new StempeedArticleStore(jdbc, versions);
        jdbc.update("UPDATE LETTNBBS SET STEMPEED_VERSION = ? WHERE BBS_ID = ? AND NTT_ID = ?",
                versions.maxStored() - 1, KEY.boardId(), KEY.articleId());
        jdbc.update("UPDATE LETTNBBS SET NTT_SJ = 'Allowed legacy change' WHERE BBS_ID = ? AND NTT_ID = ?",
                KEY.boardId(), KEY.articleId());
        var last = editor.read(KEY, OWNER);
        assertEquals(versions.wire(versions.maxStored()), last.version());
        assertEquals(HttpStatus.CONFLICT, assertThrows(ResponseStatusException.class, () ->
                editor.patch(KEY, OWNER, Long.parseLong(last.version()), "Rejected title", "Rejected body")).getStatusCode());
        assertThrows(DataIntegrityViolationException.class, () -> jdbc.update(
                "UPDATE LETTNBBS SET NTT_SJ = 'Rejected legacy change' WHERE BBS_ID = ? AND NTT_ID = ?",
                KEY.boardId(), KEY.articleId()));
        assertEquals(last, editor.read(KEY, OWNER));
    }

    @Test
    void existingMissingOrLongContentCanBeCorrected() {
        String legacyTitle = "x".repeat(2000);
        jdbc.update("UPDATE LETTNBBS SET NTT_SJ = ?, NTT_CN = NULL WHERE BBS_ID = ? AND NTT_ID = ?",
                legacyTitle, KEY.boardId(), KEY.articleId());
        assertEquals(new StempeedArticleStore.Article(KEY.boardId(), KEY.articleId(), legacyTitle, "", "1"),
                store.read(KEY, OWNER));
        assertEquals("2", store.patch(KEY, OWNER, 1, "Corrected title", "Corrected body").version());
    }

    @Test
    void requestRequiresAuthenticationSingleValidPreconditionAndBoundedExactJson() {
        var editor = new StempeedArticleEditor(database, new ObjectMapper(), MEMORY);
        assertEquals(HttpStatus.UNAUTHORIZED, assertThrows(ResponseStatusException.class,
                () -> editor.get(KEY.boardId(), Long.toString(KEY.articleId()))).getStatusCode());
        LoginVO principal = new LoginVO();
        principal.setUniqId(OWNER.authorId());
        SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(
                principal, null, List.of(new SimpleGrantedAuthority("ROLE_USER"))));
        assertEquals(HttpStatus.BAD_REQUEST, assertThrows(ResponseStatusException.class,
                () -> editor.get(KEY.boardId(), "9007199254740992")).getStatusCode());
        assertRejected(editor, null, "{}", HttpStatus.PRECONDITION_REQUIRED);
        assertRejected(editor, "W/\"0\"", "{}", HttpStatus.BAD_REQUEST);
        for (String value : List.of("""
                {"title":"valid","body":null}""", """
                {"title":"valid","body":"valid","other":"invalid"}""", """
                {"title":"valid","title":"duplicate","body":"valid"}""", """
                {"title":"valid","body":"valid"} {}""", """
                {"title":"  ","body":"valid"}""", """
                {"title":"%s","body":"valid"}""".formatted("🧾".repeat(51)), """
                {"title":"valid","body":"%s"}""".formatted("x".repeat(4001)))) {
            assertRejected(editor, "\"0\"", value, HttpStatus.BAD_REQUEST);
        }
        assertRejected(editor, "\"0\"", " ".repeat(32 * 1024 + 1), HttpStatus.PAYLOAD_TOO_LARGE);
        assertEquals("0", store.read(KEY, OWNER).version());
    }

    private Callable<HttpStatus> contender(CyclicBarrier barrier, String name) {
        return () -> {
            barrier.await(5, TimeUnit.SECONDS);
            try {
                store.patch(KEY, OWNER, 0, name + " title", name + " body");
                return HttpStatus.OK;
            } catch (ResponseStatusException error) {
                return HttpStatus.valueOf(error.getStatusCode().value());
            }
        };
    }

    private Map<String, Object> otherFields() {
        var row = jdbc.queryForMap("SELECT * FROM LETTNBBS WHERE BBS_ID = ? AND NTT_ID = ?", KEY.boardId(), KEY.articleId());
        row.remove("NTT_SJ");
        row.remove("NTT_CN");
        row.remove("STEMPEED_VERSION");
        return row;
    }

    private void assertRejected(StempeedArticleEditor editor, String precondition, String json, HttpStatus status) {
        var request = new MockHttpServletRequest();
        if (precondition != null) {
            request.addHeader(HttpHeaders.IF_MATCH, precondition);
        }
        request.setContent(json.getBytes(StandardCharsets.UTF_8));
        assertEquals(status, assertThrows(ResponseStatusException.class,
                () -> editor.patch(KEY.boardId(), Long.toString(KEY.articleId()), request)).getStatusCode());
    }
}
