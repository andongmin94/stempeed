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
    private final StempeedCatalogVersions versions;

    StempeedArticleStore(JdbcTemplate jdbc, StempeedCatalogVersions versions) {
        this.jdbc = jdbc;
        this.versions = versions;
    }

    Article read(Key key, Actor actor) {
        Stored row = jdbc.query("""
                SELECT NTT_SJ, NTT_CN, STEMPEED_VERSION, FRST_REGISTER_ID
                FROM LETTNBBS WHERE BBS_ID = ? AND NTT_ID = ? AND USE_AT = 'Y'
                """, result -> result.next()
                ? new Stored(new Article(key.boardId(), key.articleId(), Objects.toString(result.getString("NTT_SJ"), ""),
                        Objects.toString(result.getString("NTT_CN"), ""), versions.wire(result.getLong("STEMPEED_VERSION"))),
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
        long stored = versions.stored(version);
        // Evaluate version, authorization, and the visible row condition in the same UPDATE.
        int updated = jdbc.update("""
                UPDATE LETTNBBS SET NTT_SJ = ?, NTT_CN = ?
                WHERE BBS_ID = ? AND NTT_ID = ? AND USE_AT = 'Y'
                  AND STEMPEED_VERSION = ? AND STEMPEED_VERSION < ? AND (? = TRUE OR FRST_REGISTER_ID = ?)
                """, title, body, key.boardId(), key.articleId(), stored, versions.maxStored(), actor.admin(), actor.authorId());
        if (updated == 0) {
            Article current = read(key, actor); // Distinguish missing and forbidden rows without another write.
            if (stored == versions.maxStored() && current.version().equals(Long.toString(version))) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Row version exhausted");
            }
            throw new ResponseStatusException(HttpStatus.PRECONDITION_FAILED);
        }
        // Return the exact committed write, even if a different editor changes the row immediately afterward.
        return new Article(key.boardId(), key.articleId(), title, body, versions.wire(stored + 1));
    }
}
