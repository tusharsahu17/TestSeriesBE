require('dotenv').config();
const { createDbConnection } = require('./db');

async function initExamPdfTables() {
  let connection;
  try {
    connection = await createDbConnection();

    // 1. exam_categories
    await connection.query(`
      CREATE TABLE IF NOT EXISTS exam_categories (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        slug VARCHAR(255) NOT NULL UNIQUE,
        description TEXT NULL,
        status ENUM('active', 'inactive') NOT NULL DEFAULT 'active',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_exam_categories_status (status),
        INDEX idx_exam_categories_name (name)
      )
    `);

    // 2. pdf_subcategories
    await connection.query(`
      CREATE TABLE IF NOT EXISTS pdf_subcategories (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(100) NOT NULL UNIQUE,
        slug VARCHAR(100) NOT NULL UNIQUE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )
    `);

    // Insert the two predefined subcategories if missing
    await connection.query(`
      INSERT INTO pdf_subcategories (name, slug)
      VALUES
        ('Notes', 'notes'),
        ('Question Papers', 'question-papers')
      ON DUPLICATE KEY UPDATE
        name = VALUES(name)
    `);

    // 3. exam_pdfs
    await connection.query(`
      CREATE TABLE IF NOT EXISTS exam_pdfs (
        id INT AUTO_INCREMENT PRIMARY KEY,
        exam_category_id INT NOT NULL,
        subcategory_id INT NOT NULL,
        title VARCHAR(255) NOT NULL,
        description TEXT NULL,
        file_name VARCHAR(255) NOT NULL,
        original_name VARCHAR(255) NOT NULL,
        file_path VARCHAR(500) NOT NULL,
        file_url VARCHAR(500) NOT NULL,
        storage_provider VARCHAR(50) NOT NULL DEFAULT 'local',
        file_size BIGINT NOT NULL,
        mime_type VARCHAR(100) NOT NULL DEFAULT 'application/pdf',
        status ENUM('published', 'draft', 'inactive') NOT NULL DEFAULT 'published',
        uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_exam_pdfs_cat_sub (exam_category_id, subcategory_id),
        INDEX idx_exam_pdfs_status (status),
        INDEX idx_exam_pdfs_uploaded_at (uploaded_at),
        CONSTRAINT fk_exam_pdfs_category
          FOREIGN KEY (exam_category_id) REFERENCES exam_categories(id) ON DELETE CASCADE,
        CONSTRAINT fk_exam_pdfs_subcategory
          FOREIGN KEY (subcategory_id) REFERENCES pdf_subcategories(id) ON DELETE RESTRICT
      )
    `);

    console.log('Exam-wise PDF tables initialized successfully.');
  } finally {
    if (connection) {
      await connection.end();
    }
  }
}

if (require.main === module) {
  initExamPdfTables()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Error initializing exam PDF tables:', err);
      process.exit(1);
    });
}

module.exports = { initExamPdfTables };
