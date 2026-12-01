const { createDbConnection } = require('../config/db');

function formatExamPdfRow(row, isAdmin = false) {
  if (!row) return null;
  const viewPath = isAdmin
    ? `/api/admin/exam-pdfs/${row.id}/view`
    : `/api/exam-pdfs/${row.id}/view`;
  const downloadPath = isAdmin
    ? `/api/admin/exam-pdfs/${row.id}/download`
    : `/api/exam-pdfs/${row.id}/download`;

  return {
    id: row.id,
    examCategoryId: row.exam_category_id,
    exam_category_id: row.exam_category_id,
    categoryName: row.category_name,
    categorySlug: row.category_slug,
    subcategoryId: row.subcategory_id,
    subcategory_id: row.subcategory_id,
    subcategoryName: row.subcategory_name,
    subcategorySlug: row.subcategory_slug,
    title: row.title,
    description: row.description,
    fileName: row.file_name,
    file_name: row.file_name,
    originalName: row.original_name,
    original_name: row.original_name,
    filePath: row.file_path,
    file_path: row.file_path,
    fileUrl: row.file_url,
    file_url: row.file_url,
    storageProvider: row.storage_provider,
    viewUrl: viewPath,
    downloadUrl: downloadPath,
    fileSize: Number(row.file_size),
    file_size: Number(row.file_size),
    mimeType: row.mime_type,
    mime_type: row.mime_type,
    status: row.status,
    uploadedAt: row.uploaded_at,
    uploaded_at: row.uploaded_at,
    updatedAt: row.updated_at,
    updated_at: row.updated_at,
  };
}

async function getAllSubcategories() {
  let connection;
  try {
    connection = await createDbConnection();
    const [rows] = await connection.query(
      'SELECT id, name, slug, created_at, updated_at FROM pdf_subcategories ORDER BY id ASC'
    );
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      slug: row.slug,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
  } finally {
    if (connection) await connection.end();
  }
}

async function getSubcategoryById(id) {
  let connection;
  try {
    connection = await createDbConnection();
    const [rows] = await connection.query(
      'SELECT id, name, slug, created_at, updated_at FROM pdf_subcategories WHERE id = ? LIMIT 1',
      [id]
    );
    return rows.length ? rows[0] : null;
  } finally {
    if (connection) await connection.end();
  }
}

async function getSubcategoryBySlug(slug) {
  let connection;
  try {
    connection = await createDbConnection();
    const [rows] = await connection.query(
      'SELECT id, name, slug, created_at, updated_at FROM pdf_subcategories WHERE slug = ? LIMIT 1',
      [slug]
    );
    return rows.length ? rows[0] : null;
  } finally {
    if (connection) await connection.end();
  }
}

async function getSubcategoriesForCategory(categoryId, { publishedOnly = false } = {}) {
  let connection;
  try {
    connection = await createDbConnection();
    const statusFilter = publishedOnly ? "AND ep.status = 'published'" : '';

    const [rows] = await connection.query(
      `SELECT
         ps.id,
         ps.name,
         ps.slug,
         ps.created_at,
         ps.updated_at,
         COUNT(ep.id) AS pdf_count
       FROM pdf_subcategories ps
       LEFT JOIN exam_pdfs ep
         ON ep.subcategory_id = ps.id
         AND ep.exam_category_id = ?
         ${statusFilter}
       GROUP BY ps.id
       ORDER BY ps.id ASC`,
      [categoryId]
    );

    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      slug: row.slug,
      pdfCount: Number(row.pdf_count || 0),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
  } finally {
    if (connection) await connection.end();
  }
}

async function findDuplicatePdf({ examCategoryId, subcategoryId, originalName, title }) {
  let connection;
  try {
    connection = await createDbConnection();
    const [rows] = await connection.query(
      `SELECT id, title, original_name
       FROM exam_pdfs
       WHERE exam_category_id = ?
         AND subcategory_id = ?
         AND (LOWER(TRIM(original_name)) = LOWER(?) OR LOWER(TRIM(title)) = LOWER(?))
       LIMIT 1`,
      [examCategoryId, subcategoryId, String(originalName).trim(), String(title).trim()]
    );
    return rows.length ? rows[0] : null;
  } finally {
    if (connection) await connection.end();
  }
}

async function createExamPdf(data) {
  let connection;
  try {
    connection = await createDbConnection();
    const {
      exam_category_id,
      subcategory_id,
      title,
      description = null,
      file_name,
      original_name,
      file_path,
      file_url,
      storage_provider = 'local',
      file_size,
      mime_type = 'application/pdf',
      status = 'published',
    } = data;

    const [result] = await connection.query(
      `INSERT INTO exam_pdfs
        (exam_category_id, subcategory_id, title, description, file_name, original_name,
         file_path, file_url, storage_provider, file_size, mime_type, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        exam_category_id,
        subcategory_id,
        title,
        description,
        file_name,
        original_name,
        file_path,
        file_url,
        storage_provider,
        file_size,
        mime_type,
        status,
      ]
    );

    return await getExamPdfById(result.insertId, { isAdmin: true });
  } finally {
    if (connection) await connection.end();
  }
}

async function getAllExamPdfs(options = {}) {
  let connection;
  try {
    connection = await createDbConnection();
    const {
      categoryId,
      subcategoryId,
      status,
      search,
      sortBy = 'uploaded_at',
      order = 'DESC',
      page,
      limit,
      publishedOnly = false,
      isAdmin = false,
    } = options;

    const conditions = [];
    const params = [];

    if (publishedOnly) {
      conditions.push("ep.status = 'published'");
      conditions.push("ec.status = 'active'");
    } else if (status && ['published', 'draft', 'inactive'].includes(status)) {
      conditions.push('ep.status = ?');
      params.push(status);
    }

    if (categoryId) {
      conditions.push('ep.exam_category_id = ?');
      params.push(Number(categoryId));
    }

    if (subcategoryId) {
      conditions.push('ep.subcategory_id = ?');
      params.push(Number(subcategoryId));
    }

    if (search && search.trim()) {
      conditions.push('(ep.title LIKE ? OR ep.description LIKE ? OR ep.original_name LIKE ?)');
      const term = `%${search.trim()}%`;
      params.push(term, term, term);
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    const allowedSort = {
      id: 'ep.id',
      title: 'ep.title',
      uploaded_at: 'ep.uploaded_at',
      updated_at: 'ep.updated_at',
      file_size: 'ep.file_size',
      name: 'ep.title',
    };
    const safeSort = allowedSort[sortBy] || 'ep.uploaded_at';
    const safeOrder = String(order).toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

    const [countRows] = await connection.query(
      `SELECT COUNT(*) AS total
       FROM exam_pdfs ep
       INNER JOIN exam_categories ec ON ec.id = ep.exam_category_id
       INNER JOIN pdf_subcategories ps ON ps.id = ep.subcategory_id
       ${whereClause}`,
      params
    );
    const total = Number(countRows[0]?.total || 0);

    let dataQuery = `
      SELECT
        ep.*,
        ec.name AS category_name,
        ec.slug AS category_slug,
        ps.name AS subcategory_name,
        ps.slug AS subcategory_slug
      FROM exam_pdfs ep
      INNER JOIN exam_categories ec ON ec.id = ep.exam_category_id
      INNER JOIN pdf_subcategories ps ON ps.id = ep.subcategory_id
      ${whereClause}
      ORDER BY ${safeSort} ${safeOrder}, ep.id DESC
    `;

    const queryParams = [...params];
    const parsedLimit = limit ? Math.max(1, parseInt(limit, 10)) : null;
    const parsedPage = page ? Math.max(1, parseInt(page, 10)) : 1;

    if (parsedLimit) {
      const offset = (parsedPage - 1) * parsedLimit;
      dataQuery += ' LIMIT ? OFFSET ?';
      queryParams.push(parsedLimit, offset);
    }

    const [rows] = await connection.query(dataQuery, queryParams);

    return {
      pdfs: rows.map((r) => formatExamPdfRow(r, isAdmin)),
      total,
      page: parsedLimit ? parsedPage : 1,
      limit: parsedLimit || total,
      totalPages: parsedLimit ? Math.max(1, Math.ceil(total / parsedLimit)) : 1,
    };
  } finally {
    if (connection) await connection.end();
  }
}

async function getExamPdfById(id, { publishedOnly = false, isAdmin = false } = {}) {
  let connection;
  try {
    connection = await createDbConnection();
    const publishedClause = publishedOnly
      ? "AND ep.status = 'published' AND ec.status = 'active'"
      : '';

    const [rows] = await connection.query(
      `SELECT
         ep.*,
         ec.name AS category_name,
         ec.slug AS category_slug,
         ps.name AS subcategory_name,
         ps.slug AS subcategory_slug
       FROM exam_pdfs ep
       INNER JOIN exam_categories ec ON ec.id = ep.exam_category_id
       INNER JOIN pdf_subcategories ps ON ps.id = ep.subcategory_id
       WHERE ep.id = ? ${publishedClause}
       LIMIT 1`,
      [id]
    );

    if (rows.length === 0) return null;
    return formatExamPdfRow(rows[0], isAdmin);
  } finally {
    if (connection) await connection.end();
  }
}

async function updateExamPdf(id, data) {
  let connection;
  try {
    connection = await createDbConnection();
    const updates = [];
    const params = [];

    if (data.title !== undefined) {
      updates.push('title = ?');
      params.push(String(data.title).trim());
    }
    if (data.description !== undefined) {
      updates.push('description = ?');
      params.push(data.description ? String(data.description).trim() : null);
    }
    if (data.status !== undefined && ['published', 'draft', 'inactive'].includes(data.status)) {
      updates.push('status = ?');
      params.push(data.status);
    }
    if (data.exam_category_id !== undefined) {
      updates.push('exam_category_id = ?');
      params.push(Number(data.exam_category_id));
    }
    if (data.subcategory_id !== undefined) {
      updates.push('subcategory_id = ?');
      params.push(Number(data.subcategory_id));
    }

    if (updates.length > 0) {
      params.push(id);
      await connection.query(`UPDATE exam_pdfs SET ${updates.join(', ')} WHERE id = ?`, params);
    }

    return await getExamPdfById(id, { isAdmin: true });
  } finally {
    if (connection) await connection.end();
  }
}

async function replaceExamPdfFile(id, fileData) {
  let connection;
  try {
    connection = await createDbConnection();
    const {
      file_name,
      original_name,
      file_path,
      file_url,
      storage_provider,
      file_size,
      mime_type = 'application/pdf',
    } = fileData;

    await connection.query(
      `UPDATE exam_pdfs
       SET file_name = ?,
           original_name = ?,
           file_path = ?,
           file_url = ?,
           storage_provider = ?,
           file_size = ?,
           mime_type = ?
       WHERE id = ?`,
      [
        file_name,
        original_name,
        file_path,
        file_url,
        storage_provider,
        file_size,
        mime_type,
        id,
      ]
    );

    return await getExamPdfById(id, { isAdmin: true });
  } finally {
    if (connection) await connection.end();
  }
}

async function deleteExamPdf(id) {
  let connection;
  try {
    connection = await createDbConnection();
    const existing = await getExamPdfById(id, { isAdmin: true });
    if (!existing) return null;
    await connection.query('DELETE FROM exam_pdfs WHERE id = ?', [id]);
    return existing;
  } finally {
    if (connection) await connection.end();
  }
}

module.exports = {
  getAllSubcategories,
  getSubcategoryById,
  getSubcategoryBySlug,
  getSubcategoriesForCategory,
  findDuplicatePdf,
  createExamPdf,
  getAllExamPdfs,
  getExamPdfById,
  updateExamPdf,
  replaceExamPdfFile,
  deleteExamPdf,
};
