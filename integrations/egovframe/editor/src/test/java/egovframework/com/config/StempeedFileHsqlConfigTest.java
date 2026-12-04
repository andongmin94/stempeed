// SPDX-License-Identifier: Apache-2.0
package egovframework.com.config;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.SQLException;

import com.zaxxer.hikari.HikariDataSource;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.jdbc.datasource.embedded.EmbeddedDatabase;
import org.springframework.mock.env.MockEnvironment;

class StempeedFileHsqlConfigTest {
    @TempDir
    Path directory;

    @Test
    void retainsUpstreamInMemoryDefault() throws SQLException {
        var config = new EgovConfigAppDatasource(new MockEnvironment().withProperty("Globals.DbType", "hsql"));
        config.init();
        var database = (EmbeddedDatabase) config.dataSource();
        try (var connection = database.getConnection()) {
            assertTrue(connection.getMetaData().getURL().startsWith("jdbc:hsqldb:mem:"));
        } finally {
            database.shutdown();
        }
    }

    @Test
    void refusesMissingAndNonFileCatalogSettings() {
        var environment = recoveryEnvironment();
        assertFileUrlRejected(environment);
        for (String url : new String[] {
                "jdbc:hsqldb:mem:wrong", "jdbc:hsqldb:hsql://127.0.0.1/recovery", "jdbc:hsqldb:file:relative" }) {
            assertFileUrlRejected(environment.withProperty("Globals.hsql.Url", url));
        }
        environment.withProperty("Globals.hsql.Url", "jdbc:hsqldb:file:" + catalogPath())
            .withProperty("Globals.hsql.DriverClassName", "net.sf.log4jdbc.DriverSpy");
        assertFileUrlRejected(environment);
    }

    @Test
    void rejectsUnregisteredEditorCatalogInDatasourceConfiguration() {
        var environment = recoveryEnvironment()
            .withProperty("Globals.hsql.Url", "jdbc:hsqldb:file:" + catalogPath() + ";shutdown=true")
            .withProperty("stempeed.editor.enabled", "true");
        var missing = assertThrows(IllegalStateException.class, new EgovConfigAppDatasource(environment)::init);
        assertTrue(missing.getMessage().contains("stempeed.recovery.generation"));
        environment.withProperty("stempeed.recovery.generation", "9223372");
        assertThrows(IllegalStateException.class, new EgovConfigAppDatasource(environment)::init);
        assertTrue(Files.notExists(directory.resolve("assignments.properties")));
        environment.withProperty("stempeed.recovery.generation", "1");
        new EgovConfigAppDatasource(environment).init();
    }

    @Test
    void reopensAnExplicitCatalogWithoutResettingValues() throws SQLException, IOException {
        String url = "jdbc:hsqldb:file:" + catalogPath() + ";shutdown=true";
        var environment = recoveryEnvironment().withProperty("Globals.hsql.Url", url);
        try (var database = fileDataSource(environment);
                var connection = database.getConnection();
                var statement = connection.createStatement()) {
            statement.executeUpdate("CREATE TABLE EXERCISE (ROW_VERSION BIGINT NOT NULL)");
            statement.executeUpdate("INSERT INTO EXERCISE VALUES (1)");
        }
        assertTrue(Files.exists(directory.resolve("assignments.script")));
        assertTrue(Files.readString(directory.resolve("assignments.properties")).contains("modified=no"));
        try (var database = fileDataSource(environment.withProperty("Globals.hsql.Url", url + ";ifexists=true"));
                var connection = database.getConnection();
                var statement = connection.createStatement();
                var result = statement.executeQuery("SELECT ROW_VERSION FROM EXERCISE")) {
            assertTrue(result.next());
            assertEquals(1, result.getLong(1));
        }
    }

    private String catalogPath() {
        return directory.resolve("assignments").toString().replace('\\', '/');
    }

    private static MockEnvironment recoveryEnvironment() {
        return new MockEnvironment().withProperty("Globals.DbType", "hsql")
            .withProperty("stempeed.recovery.file", "true")
            .withProperty("Globals.hsql.DriverClassName", "org.hsqldb.jdbc.JDBCDriver")
            .withProperty("Globals.hsql.UserName", "sa")
            .withProperty("Globals.hsql.Password", "");
    }

    private static void assertFileUrlRejected(MockEnvironment environment) {
        var config = new EgovConfigAppDatasource(environment);
        var error = assertThrows(IllegalStateException.class, config::init);
        assertTrue(error.getMessage().contains("jdbc:hsqldb:file:<absolute catalog path>"));
    }

    private static HikariDataSource fileDataSource(MockEnvironment environment) {
        var config = new EgovConfigAppDatasource(environment);
        config.init();
        return (HikariDataSource) config.dataSource();
    }
}
