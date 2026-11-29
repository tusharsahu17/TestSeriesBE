require("dotenv").config();
const { createDbConnection } = require("./db");

/**
 * Get the actual ID column type from a table.
 * Returns INT, BIGINT, INT UNSIGNED, etc.
 */
async function getIdColumnType(connection, tableName) {
  const allowedTables = [
    "subjects",
    "topics",
    "subtopics",
    "tests",
    "questions",
  ];

  if (!allowedTables.includes(tableName)) {
    throw new Error(`Invalid table name: ${tableName}`);
  }

  const [rows] = await connection.query(
    `SELECT COLUMN_TYPE
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = ?
       AND COLUMN_NAME = 'id'`,
    [tableName],
  );

  if (rows.length && rows[0].COLUMN_TYPE) {
    return rows[0].COLUMN_TYPE.toUpperCase();
  }

  throw new Error(`Could not determine ID type for table: ${tableName}`);
}

/**
 * Check whether a column exists.
 */
async function columnExists(connection, tableName, columnName) {
  const [rows] = await connection.query(
    `SELECT COLUMN_NAME
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = ?
       AND COLUMN_NAME = ?`,
    [tableName, columnName],
  );

  return rows.length > 0;
}

/**
 * Add a column only if it doesn't already exist.
 */
async function ensureColumn(connection, tableName, columnName, definition) {
  if (await columnExists(connection, tableName, columnName)) {
    console.log(`Column ${tableName}.${columnName} already exists.`);
    return;
  }

  const sql = `ALTER TABLE \`${tableName}\` ADD COLUMN \`${columnName}\` ${definition}`;

  try {
    await connection.query(sql);
    console.log(`Added column ${tableName}.${columnName}`);
  } catch (error) {
    // Handle a concurrent schema update safely.
    if (error.code === "ER_DUP_FIELDNAME") {
      return;
    }

    console.error(`Failed SQL: ${sql}`);
    throw error;
  }
}

/**
 * Check whether the exact foreign key relationship exists.
 */
async function foreignKeyExists(
  connection,
  tableName,
  columnName,
  referencedTable,
  referencedColumn = "id",
) {
  const [rows] = await connection.query(
    `SELECT CONSTRAINT_NAME
     FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = ?
       AND COLUMN_NAME = ?
       AND REFERENCED_TABLE_NAME = ?
       AND REFERENCED_COLUMN_NAME = ?`,
    [tableName, columnName, referencedTable, referencedColumn],
  );

  return rows.length > 0;
}

/**
 * Add a foreign key only if the exact relationship doesn't exist.
 */
async function ensureForeignKey(
  connection,
  tableName,
  columnName,
  referencedTable,
  referencedColumn = "id",
  onDelete = "SET NULL",
) {
  if (
    await foreignKeyExists(
      connection,
      tableName,
      columnName,
      referencedTable,
      referencedColumn,
    )
  ) {
    console.log(
      `Foreign key ${tableName}.${columnName} -> ${referencedTable}.${referencedColumn} already exists.`,
    );
    return;
  }

  // const allowedTables = ["tests", "questions", "topics", "subtopics"];
  const allowedTables = [
    "tests",
    "questions",
    "topics",
    "subtopics",
    "subjects",
  ];

  if (
    !allowedTables.includes(tableName) ||
    !allowedTables.includes(referencedTable)
  ) {
    throw new Error("Invalid table used for foreign key.");
  }

  const allowedDeleteActions = ["SET NULL", "CASCADE", "RESTRICT"];

  if (!allowedDeleteActions.includes(onDelete)) {
    throw new Error("Invalid ON DELETE action.");
  }

  const constraintName = `fk_${tableName}_${columnName}`;

  const sql = `
    ALTER TABLE \`${tableName}\`
    ADD CONSTRAINT \`${constraintName}\`
    FOREIGN KEY (\`${columnName}\`)
    REFERENCES \`${referencedTable}\` (\`${referencedColumn}\`)
    ON DELETE ${onDelete}
  `;

  try {
    await connection.query(sql);

    console.log(
      `Added FK: ${tableName}.${columnName} -> ${referencedTable}.${referencedColumn}`,
    );
  } catch (error) {
    // If another initialization added the FK concurrently, verify it.
    if (
      await foreignKeyExists(
        connection,
        tableName,
        columnName,
        referencedTable,
        referencedColumn,
      )
    ) {
      return;
    }
    console.error("Failed adding foreign key.");
    console.error("Failed SQL:", sql);
    console.error("Error code:", error.code);
    console.error("Error message:", error.message);

    throw error;
  }
}

/**
 * Initialize topic-wise test schema.
 */
async function initTopicWiseTests(existingConnection = null) {
  let connection = existingConnection;
  const shouldClose = !existingConnection;

  let currentSql = "";

  try {
    if (!connection) {
      connection = await createDbConnection();
    }

    const [dbInfo] = await connection.query(
      `SELECT DATABASE() AS db_name, VERSION() AS db_version`,
    );

    console.log("Initializing topic-wise schema:", dbInfo);

    // --------------------------------------------------
    // 1. Ensure topics table exists
    // --------------------------------------------------

    const subjectIdType = await getIdColumnType(connection, "subjects");

    currentSql = `
      CREATE TABLE IF NOT EXISTS topics (
        id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        subject_id ${subjectIdType} NOT NULL,
        name VARCHAR(255) NOT NULL,
        description TEXT DEFAULT NULL,
        is_active BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
          ON UPDATE CURRENT_TIMESTAMP,
        KEY idx_topics_subject_id (subject_id)
      )
    `;

    await connection.query(currentSql);

    // Read actual topic ID type after table creation.
    const topicIdType = await getIdColumnType(connection, "topics");

    // --------------------------------------------------
    // 2. Ensure subtopics table exists
    // --------------------------------------------------

    currentSql = `
      CREATE TABLE IF NOT EXISTS subtopics (
        id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        topic_id ${topicIdType} NOT NULL,
        name VARCHAR(255) NOT NULL,
        description TEXT DEFAULT NULL,
        is_active BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
          ON UPDATE CURRENT_TIMESTAMP,
        KEY idx_subtopics_topic_id (topic_id)
      )
    `;

    await connection.query(currentSql);

    const subtopicIdType = await getIdColumnType(connection, "subtopics");

    // --------------------------------------------------
    // 3. Ensure test_topics junction table exists
    // --------------------------------------------------

    const testIdType = await getIdColumnType(connection, "tests");

    currentSql = `
      CREATE TABLE IF NOT EXISTS test_topics (
        id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        test_id ${testIdType} NOT NULL,
        topic_id ${topicIdType} NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_test_topic (test_id, topic_id),
        KEY idx_test_topics_topic_id (topic_id)
      )
    `;

    await connection.query(currentSql);

    // --------------------------------------------------
    // 4. Ensure test_questions junction table exists
    // --------------------------------------------------

    const questionIdType = await getIdColumnType(connection, "questions");

    currentSql = `
      CREATE TABLE IF NOT EXISTS test_questions (
        id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        test_id ${testIdType} NOT NULL,
        question_id ${questionIdType} NOT NULL,
        question_order INT DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
          ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_test_question (test_id, question_id),
        KEY idx_test_questions_question_id (question_id)
      )
    `;

    await connection.query(currentSql);

    // --------------------------------------------------
    // 5. Ensure tests columns exist
    // --------------------------------------------------

    await ensureColumn(connection, "tests", "topic_id", `${topicIdType} NULL`);

    await ensureColumn(
      connection,
      "tests",
      "subtopic_id",
      `${subtopicIdType} NULL`,
    );

    // --------------------------------------------------
    // 6. Ensure tests foreign keys
    // --------------------------------------------------

    await ensureForeignKey(
      connection,
      "tests",
      "topic_id",
      "topics",
      "id",
      "SET NULL",
    );

    await ensureForeignKey(
      connection,
      "tests",
      "subtopic_id",
      "subtopics",
      "id",
      "SET NULL",
    );

    // --------------------------------------------------
    // 7. Ensure questions columns exist
    // --------------------------------------------------

    await ensureColumn(
      connection,
      "questions",
      "subject_id",
      `${subjectIdType} NULL`,
    );

    await ensureColumn(
      connection,
      "questions",
      "topic_id",
      `${topicIdType} NULL`,
    );

    await ensureColumn(
      connection,
      "questions",
      "subtopic_id",
      `${subtopicIdType} NULL`,
    );

    // --------------------------------------------------
    // 8. Ensure questions foreign keys
    // --------------------------------------------------

    await ensureForeignKey(
      connection,
      "questions",
      "subject_id",
      "subjects",
      "id",
      "SET NULL",
    );

    await ensureForeignKey(
      connection,
      "questions",
      "topic_id",
      "topics",
      "id",
      "SET NULL",
    );

    await ensureForeignKey(
      connection,
      "questions",
      "subtopic_id",
      "subtopics",
      "id",
      "SET NULL",
    );

    console.log(
      "Topic-wise test schema and hierarchy tables initialized successfully.",
    );
  } catch (error) {
    console.error("Topic-wise schema initialization failed.");
    console.error("Database:", connection ? "Connected" : "Not connected");
    // console.error("Failed SQL:", currentSql);
    console.error("Last tracked SQL:", currentSql);
    console.error("Error code:", error.code);
    console.error("Error message:", error.message);

    throw error;
  } finally {
    if (shouldClose && connection) {
      await connection.end();
    }
  }
}

/**
 * Ensure schema initialization.
 * Cache initialization only for calls without an externally supplied
 * connection.
 */
let ensurePromise = null;

async function ensureTopicWiseTests(existingConnection = null) {
  if (existingConnection) {
    return initTopicWiseTests(existingConnection);
  }

  if (!ensurePromise) {
    ensurePromise = initTopicWiseTests().catch((error) => {
      ensurePromise = null;
      throw error;
    });
  }

  return ensurePromise;
}

// --------------------------------------------------
// Run directly from command line
// --------------------------------------------------

if (require.main === module) {
  initTopicWiseTests()
    .then(() => {
      console.log("Schema initialization completed.");
      process.exit(0);
    })
    .catch((error) => {
      console.error("Schema initialization failed:", error);
      process.exit(1);
    });
}

module.exports = {
  initTopicWiseTests,
  ensureTopicWiseTests,
};
