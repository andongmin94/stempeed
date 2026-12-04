// SPDX-License-Identifier: Apache-2.0
package egovframework.stempeed.editor;

import javax.sql.DataSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.sql.init.dependency.DependsOnDatabaseInitialization;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/** Maps a file catalog's stored counters into a stable, distinct range of the existing decimal API. */
@Component
@ConditionalOnProperty(name = "stempeed.editor.enabled", havingValue = "true")
@DependsOnDatabaseInitialization
public final class StempeedCatalogVersions {
    static final long STRIDE = 1_000_000_000_000L;
    private static final long MAX_GENERATION = Long.MAX_VALUE / STRIDE - 1;
    private final long base;
    private final long maxStored;

    @Autowired
    StempeedCatalogVersions(DataSource source,
            @Value("${stempeed.recovery.file:false}") boolean fileMode,
            @Value("${stempeed.recovery.generation:}") String generation) {
        this(generationNumber(fileMode, generation));
        if (fileMode) {
            var jdbc = new JdbcTemplate(source);
            boolean fileCatalog = Boolean.TRUE.equals(jdbc.execute((ConnectionCallback<Boolean>) connection ->
                    connection.getMetaData().getURL().startsWith("jdbc:hsqldb:file:")));
            if (!fileCatalog) throw new IllegalStateException("Prepare the file HSQL build with --file-hsql");
            constrainFileCounters(jdbc);
        }
    }

    StempeedCatalogVersions(long generation) {
        if (generation < 0 || generation > MAX_GENERATION) throw invalidGeneration();
        base = generation * STRIDE;
        maxStored = generation == 0 ? Long.MAX_VALUE : STRIDE - 1;
    }

    long maxStored() { return maxStored; }

    long stored(long wire) {
        if (wire < base || wire - base > maxStored) return -1;
        return wire - base;
    }

    String wire(long stored) {
        if (stored < 0 || stored > maxStored) throw new IllegalStateException("Row version outside catalog range");
        return Long.toString(base + stored);
    }

    private static long generationNumber(boolean fileMode, String value) {
        if (!fileMode && value.isEmpty()) return 0;
        if (!fileMode) throw invalidGeneration();
        return requireFileGeneration(value);
    }

    /** Also called by the prepared file data source before database initialization can write. */
    public static long requireFileGeneration(String value) {
        if (!value.matches("[1-9][0-9]{0,6}")) throw invalidGeneration();
        long generation = Long.parseLong(value);
        if (generation > MAX_GENERATION) throw invalidGeneration();
        return generation;
    }

    private static IllegalStateException invalidGeneration() {
        return new IllegalStateException("File HSQL requires a unique stempeed.recovery.generation between 1 and "
                + MAX_GENERATION + " (omit it for memory HSQL)");
    }

    static void constrainFileCounters(JdbcTemplate jdbc) {
        // Apply the bound to older file snapshots too, including writes through the existing article trigger.
        jdbc.execute("ALTER TABLE LETTNBBS ADD CONSTRAINT IF NOT EXISTS STEMPEED_ARTICLE_CATALOG_COUNTER "
                + "CHECK (STEMPEED_VERSION BETWEEN 0 AND " + (STRIDE - 1) + ")");
        jdbc.execute("ALTER TABLE STEMPEED_ASSIGNMENT ADD CONSTRAINT IF NOT EXISTS STEMPEED_ASSIGNMENT_CATALOG_COUNTER "
                + "CHECK (STEMPEED_VERSION BETWEEN 0 AND " + (STRIDE - 1) + ")");
    }
}
