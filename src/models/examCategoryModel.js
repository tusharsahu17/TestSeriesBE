const { createDbConnection } = require('../config/db');

function slugify(text) {
  return String(text || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

async function ensureUniqueSlug(connection, baseSlug, excludeId = null) {
  let candidate = baseSlug || `category-${Date.now()}`;
  let suffix = 1;
  while (true) {
    const query = excludeId
      ? 'SELECT id FROM exam_categories WHERE slug = ? AND id != ? LIMIT 1'
      : 'SELECT id FROM exam_categories WHERE slug = ? LIMIT 1';
    const params = excludeId ? [candidate, excludeId] : [candidate];
    const [rows] = await connection.query(query, params);
    if (rows.length === 0) return candidate;
    suffix += 1;
    candidate = `${baseSlug}-${suffix}`;
  }
}

async function getAllExamCategories(options = {}) {
  let connection;
  try {
    connection = await createDbConnection();
    const {
      status,
      search = '',
      publishedOnly = false,
    } = options;

    const conditions = [];
    const params = [];

    if (publishedOnly) {
      conditions.push("ec.status = 'active'");
    } else if (status && ['active', 'inactive'].includes(status)) {
      conditions.push('ec.status = ?');
      params.push(status);
    }

    if (search && search.trim()) {
      conditions.push('(ec.name LIKE ? OR ec.description LIKE ?)');
      const term = `%${search.trim()}%`;
      params.push(term, term);
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const pdfStatusFilter = publishedOnly ? "AND ep.status = 'published'" : '';

    const [rows] = await connection.query(
      `SELECT
         ec.id,
         ec.name,
         ec.slug,
         ec.description,
         ec.status,
         ec.created_at,
         ec.updated_at,
         COUNT(ep.id) AS total_pdf_count,
         SUM(CASE WHEN ps.slug = 'notes' THEN 1 ELSE 0 END) AS notes_count,
         SUM(CASE WHEN ps.slug = 'question-papers' THEN 1 ELSE 0 END) AS question_papers_count
       FROM exam_categories ec
       LEFT JOIN exam_pdfs ep
         ON ep.exam_category_id = ec.id ${pdfStatusFilter}
       LEFT JOIN pdf_subcategories ps
         ON ps.id = ep.subcategory_id
       ${whereClause}
       GROUP BY ec.id
       ORDER BY ec.name ASC, ec.id ASC`,
      params
    );

    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      slug: row.slug,
      description: row.description,
      status: row.status,
      totalPdfCount: Number(row.total_pdf_count || 0),
      notesCount: Number(row.notes_count || 0),
      questionPapersCount: Number(row.question_papers_count || 0),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
  } finally {
    if (connection) await connection.end();
  }
}

async function getExamCategoryById(id, options = {}) {
  let connection;
  try {
    connection = await createDbConnection();
    const { publishedOnly = false } = options;
    const statusClause = publishedOnly ? "AND ec.status = 'active'" : '';
    const pdfStatusFilter = publishedOnly ? "AND ep.status = 'published'" : '';

    const [rows] = await connection.query(
      `SELECT
         ec.id,
         ec.name,
         ec.slug,
         ec.description,
         ec.status,
         ec.created_at,
         ec.updated_at,
         COUNT(ep.id) AS total_pdf_count,
         SUM(CASE WHEN ps.slug = 'notes' THEN 1 ELSE 0 END) AS notes_count,
         SUM(CASE WHEN ps.slug = 'question-papers' THEN 1 ELSE 0 END) AS question_papers_count
       FROM exam_categories ec
       LEFT JOIN exam_pdfs ep
         ON ep.exam_category_id = ec.id ${pdfStatusFilter}
       LEFT JOIN pdf_subcategories ps
         ON ps.id = ep.subcategory_id
       WHERE ec.id = ? ${statusClause}
       GROUP BY ec.id
       LIMIT 1`,
      [id]
    );

    if (rows.length === 0) return null;
    const row = rows[0];
    return {
      id: row.id,
      name: row.name,
      slug: row.slug,
      description: row.description,
      status: row.status,
      totalPdfCount: Number(row.total_pdf_count || 0),
      notesCount: Number(row.notes_count || 0),
      questionPapersCount: Number(row.question_papers_count || 0),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  } finally {
    if (connection) await connection.end();
  }
}

async function createExamCategory({ name, slug, description = null, status = 'active' }) {
  let connection;
  try {
    connection = await createDbConnection();
    const trimmedName = String(name).trim();

    const [existingName] = await connection.query(
      'SELECT id FROM exam_categories WHERE LOWER(TRIM(name)) = LOWER(?) LIMIT 1',
      [trimmedName]
    );
    if (existingName.length > 0) {
      const err = new Error(`Exam category "${trimmedName}" already exists`);
      err.status = 409;
      throw err;
    }

    const finalSlug = await ensureUniqueSlug(connection, slugify(slug || trimmedName));
    const safeStatus = status === 'inactive' ? 'inactive' : 'active';

    const [result] = await connection.query(
      'INSERT INTO exam_categories (name, slug, description, status) VALUES (?, ?, ?, ?)',
      [trimmedName, finalSlug, description ? String(description).trim() : null, safeStatus]
    );

    return await getExamCategoryById(result.insertId);
  } finally {
    if (connection) await connection.end();
  }
}

async function updateExamCategory(id, { name, slug, description, status }) {
  let connection;
  try {
    connection = await createDbConnection();
    const [existing] = await connection.query('SELECT * FROM exam_categories WHERE id = ?', [id]);
    if (existing.length === 0) return null;

    const updates = [];
    const params = [];

    if (name !== undefined) {
      const trimmedName = String(name).trim();
      const [dup] = await connection.query(
        'SELECT id FROM exam_categories WHERE LOWER(TRIM(name)) = LOWER(?) AND id != ? LIMIT 1',
        [trimmedName, id]
      );
      if (dup.length > 0) {
        const err = new Error(`Exam category "${trimmedName}" already exists`);
        err.status = 409;
        throw err;
      }
      updates.push('name = ?');
      params.push(trimmedName);

      if (slug === undefined) {
        const newSlug = await ensureUniqueSlug(connection, slugify(trimmedName), id);
        updates.push('slug = ?');
        params.push(newSlug);
      }
    }

    if (slug !== undefined) {
      const newSlug = await ensureUniqueSlug(connection, slugify(slug), id);
      updates.push('slug = ?');
      params.push(newSlug);
    }

    if (description !== undefined) {
      updates.push('description = ?');
      params.push(description ? String(description).trim() : null);
    }

    if (status !== undefined && ['active', 'inactive'].includes(status)) {
      updates.push('status = ?');
      params.push(status);
    }

    if (updates.length > 0) {
      params.push(id);
      await connection.query(
        `UPDATE exam_categories SET ${updates.join(', ')} WHERE id = ?`,
        params
      );
    }

    return await getExamCategoryById(id);
  } finally {
    if (connection) await connection.end();
  }
}

async function deleteExamCategory(id) {
  let connection;
  try {
    connection = await createDbConnection();
    const [existing] = await connection.query('SELECT * FROM exam_categories WHERE id = ?', [id]);
    if (existing.length === 0) return null;

    const [pdfs] = await connection.query(
      'SELECT id, file_path, storage_provider FROM exam_pdfs WHERE exam_category_id = ?',
      [id]
    );

    await connection.query('DELETE FROM exam_categories WHERE id = ?', [id]);

    return {
      deletedCategory: existing[0],
      associatedPdfs: pdfs,
    };
  } finally {
    if (connection) await connection.end();
  }
}

module.exports = {
  getAllExamCategories,
  getExamCategoryById,
  createExamCategory,
  updateExamCategory,
  deleteExamCategory,
};
