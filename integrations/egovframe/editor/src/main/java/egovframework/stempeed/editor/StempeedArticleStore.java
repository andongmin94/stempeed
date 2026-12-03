// SPDX-License-Identifier: Apache-2.0
package egovframework.stempeed.editor;

import java.util.Objects;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.server.ResponseStatusException;

/** Stores only the editor's two fields; the database owns its revision token. */
final class StempeedArticleStore {
    record Key(String boardId, long articleId) {}
    record Actor(String authorId, boolean admin) {}
    public record Article(String boardId, long articleId, String title, String body, String version) {}
    private record Stored(Article article, String authorId) {}

    private final JdbcTemplate jdbc;

    StempeedArticleStore(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    Article read(Key key, Actor actor) {
        Stored row = jdbc.query("""
                SELECT NTT_SJ, NTT_CN, STEMPEED_VERSION, FRST_REGISTER_ID
                FROM LETTNBBS WHERE BBS_ID = ? AND NTT_ID = ? AND USE_AT = 'Y'
                """, result -> result.next()
                ? new Stored(new Article(key.boardId(), key.articleId(), Objects.toString(result.getString("NTT_SJ"), ""),
                        Objects.toString(result.getString("NTT_CN"), ""), Long.toString(result.getLong("STEMPEED_VERSION"))),
                        result.getString("FRST_REGISTER_ID"))
                : null, key.boardId(), key.articleId());
        if (row == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        if (!actor.admin() && !actor.authorId().equals(row.authorId())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
        return row.article();
    }

    Article patch(Key key, Actor actor, long version, String title, String body) {
        // Evaluate version, authorization, and the visible row condition in the same UPDATE.
        int updated = jdbc.update("""
                UPDATE LETTNBBS SET NTT_SJ = ?, NTT_CN = ?
                WHERE BBS_ID = ? AND NTT_ID = ? AND USE_AT = 'Y'
                  AND STEMPEED_VERSION = ? AND (? = TRUE OR FRST_REGISTER_ID = ?)
                """, title, body, key.boardId(), key.articleId(), version, actor.admin(), actor.authorId());
        if (updated == 0) {
            read(key, actor); // Distinguish missing and forbidden rows without another write.
            throw new ResponseStatusException(HttpStatus.PRECONDITION_FAILED);
        }
        // Return the exact committed write, even if a different editor changes the row immediately afterward.
        return new Article(key.boardId(), key.articleId(), title, body, Long.toString(version + 1));
    }
}
