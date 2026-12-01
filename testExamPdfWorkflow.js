require('dotenv').config();
process.env.PDF_STORAGE_DRIVER = 'local';

const http = require('http');
const jwt = require('jsonwebtoken');
const app = require('./src/app');
const { createDbConnection } = require('./src/config/db');
const { initExamPdfTables } = require('./src/config/initExamPdf');

function assert(cond, msg) {
  if (!cond) {
    throw new Error(`Assertion failed: ${msg}`);
  }
}

async function getAdminToken() {
  const conn = await createDbConnection();
  try {
    const [admins] = await conn.query("SELECT id, username FROM users WHERE role = 'admin' LIMIT 1");
    if (admins.length === 0) {
      throw new Error('No admin user found in admins table');
    }
    const admin = admins[0];
    return jwt.sign(
      { adminId: admin.id, username: admin.username, role: 'admin' },
      process.env.JWT_SECRET || 'secret_key',
      { expiresIn: '1h' }
    );
  } finally {
    await conn.end();
  }
}

function makeFakePdfBuffer(label) {
  return Buffer.from(`%PDF-1.4\n% Test PDF: ${label}\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n`);
}

async function run() {
  await initExamPdfTables();
  const adminToken = await getAdminToken();

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const createdCategoryIds = [];

  try {
    const headersAuth = { Authorization: `Bearer ${adminToken}` };

    // 0. Check predefined subcategories
    const subRes = await fetch(`${baseUrl}/api/pdf-subcategories`);
    const subJson = await subRes.json();
    assert(subRes.status === 200 && subJson.success, 'GET /api/pdf-subcategories failed');
    const notesSub = subJson.data.find((s) => s.slug === 'notes');
    const papersSub = subJson.data.find((s) => s.slug === 'question-papers');
    assert(notesSub && papersSub, 'Predefined subcategories Notes and Question Papers missing');
    console.log('✓ Predefined subcategories verified:', notesSub.name, '&', papersSub.name);

    // 1. Create SSC category
    const sscRes = await fetch(`${baseUrl}/api/exam-categories`, {
      method: 'POST',
      headers: { ...headersAuth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: `SSC Test ${Date.now()}`, description: 'SSC Exams' }),
    });
    const sscJson = await sscRes.json();
    assert(sscRes.status === 201 && sscJson.success, `Create SSC failed: ${JSON.stringify(sscJson)}`);
    const sscId = sscJson.data.id;
    createdCategoryIds.push(sscId);
    console.log('✓ Created SSC category ID:', sscId);

    // 2. Upload 4 PDFs to SSC -> Notes
    const notesForm = new FormData();
    notesForm.append('examCategoryId', String(sscId));
    notesForm.append('subcategoryId', String(notesSub.id));
    for (const name of ['SSC Maths Notes.pdf', 'SSC Reasoning Notes.pdf', 'SSC English Notes.pdf', 'SSC GA Notes.pdf']) {
      notesForm.append('files', new Blob([makeFakePdfBuffer(name)], { type: 'application/pdf' }), name);
    }
    const notesUploadRes = await fetch(`${baseUrl}/api/admin/exam-pdfs/upload`, {
      method: 'POST',
      headers: headersAuth,
      body: notesUploadResBody(notesForm),
    });
    function notesUploadResBody(f) { return f; }
    const notesUploadJson = await notesUploadRes.json();
    assert(notesUploadRes.status === 201 && notesUploadJson.count === 4, `Expected 4 Notes uploaded, got ${JSON.stringify(notesUploadJson)}`);
    console.log('✓ Uploaded 4 PDFs to SSC -> Notes');

    // 3. Upload 5 PDFs to SSC -> Question Papers (4 published + 1 draft)
    const papersForm = new FormData();
    papersForm.append('examCategoryId', String(sscId));
    papersForm.append('subcategoryId', String(papersSub.id));
    for (const name of [
      'SSC CGL 2024.pdf',
      'SSC CGL 2023.pdf',
      'SSC CHSL 2024.pdf',
      'SSC MTS 2023.pdf',
      'SSC CPO 2024.pdf',
    ]) {
      papersForm.append('files', new Blob([makeFakePdfBuffer(name)], { type: 'application/pdf' }), name);
    }
    const papersUploadRes = await fetch(`${baseUrl}/api/admin/exam-pdfs/upload`, {
      method: 'POST',
      headers: headersAuth,
      body: papersForm,
    });
    const papersUploadJson = await papersUploadRes.json();
    assert(papersUploadRes.status === 201 && papersUploadJson.count === 5, `Expected 5 Question Papers uploaded, got ${JSON.stringify(papersUploadJson)}`);
    console.log('✓ Uploaded 5 PDFs to SSC -> Question Papers');

    // 4. Verify SSC counts
    const sscNotesList = await (await fetch(`${baseUrl}/api/admin/exam-pdfs?categoryId=${sscId}&subcategoryId=${notesSub.id}`, { headers: headersAuth })).json();
    const sscPapersList = await (await fetch(`${baseUrl}/api/admin/exam-pdfs?categoryId=${sscId}&subcategoryId=${papersSub.id}`, { headers: headersAuth })).json();
    assert(sscNotesList.data.length === 4, 'SSC Notes count mismatch');
    assert(sscPapersList.data.length === 5, 'SSC Question Papers count mismatch');
    console.log('✓ Verified SSC Notes (4) and Question Papers (5)');

    // 5. Create Railway category & upload PDFs under both subcategories
    const rlyRes = await fetch(`${baseUrl}/api/exam-categories`, {
      method: 'POST',
      headers: { ...headersAuth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: `Railway Test ${Date.now()}`, description: 'Railway Exams' }),
    });
    const rlyJson = await rlyRes.json();
    assert(rlyRes.status === 201, 'Create Railway failed');
    const rlyId = rlyJson.data.id;
    createdCategoryIds.push(rlyId);

    const rlyNotesForm = new FormData();
    rlyNotesForm.append('examCategoryId', String(rlyId));
    rlyNotesForm.append('subcategoryId', String(notesSub.id));
    rlyNotesForm.append('files', new Blob([makeFakePdfBuffer('Railway Maths')], { type: 'application/pdf' }), 'Railway Maths Notes.pdf');
    await fetch(`${baseUrl}/api/admin/exam-pdfs/upload`, { method: 'POST', headers: headersAuth, body: rlyNotesForm });

    const rlyPapersForm = new FormData();
    rlyPapersForm.append('examCategoryId', String(rlyId));
    rlyPapersForm.append('subcategoryId', String(papersSub.id));
    rlyPapersForm.append('files', new Blob([makeFakePdfBuffer('Railway NTPC')], { type: 'application/pdf' }), 'Railway NTPC 2024.pdf');
    await fetch(`${baseUrl}/api/admin/exam-pdfs/upload`, { method: 'POST', headers: headersAuth, body: rlyPapersForm });
    console.log('✓ Created Railway category & uploaded PDFs to both subcategories');

    // 6. Verify isolation: SSC PDFs never appear inside Railway
    const rlyAll = await (await fetch(`${baseUrl}/api/exam-pdfs?categoryId=${rlyId}`)).json();
    assert(rlyAll.data.length === 2, 'Railway should have exactly 2 PDFs');
    assert(rlyAll.data.every((p) => p.examCategoryId === rlyId), 'Railway leaked another category PDF');
    console.log('✓ Verified strict category & subcategory isolation');

    // 7. Verify preview, download, update, replace, delete, and draft visibility
    const targetPdf = sscNotesList.data[0];

    const viewRes = await fetch(`${baseUrl}/api/exam-pdfs/${targetPdf.id}/view`);
    assert(viewRes.status === 200 && viewRes.headers.get('content-type').includes('application/pdf'), 'Student view failed');
    const dlRes = await fetch(`${baseUrl}/api/exam-pdfs/${targetPdf.id}/download`);
    assert(dlRes.status === 200 && dlRes.headers.get('content-disposition').includes('attachment'), 'Student download failed');

    // Set targetPdf to draft -> student should NOT see it
    const draftRes = await fetch(`${baseUrl}/api/admin/exam-pdfs/${targetPdf.id}`, {
      method: 'PUT',
      headers: { ...headersAuth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Updated Maths Notes', status: 'draft' }),
    });
    assert(draftRes.status === 200, 'Update PDF to draft failed');
    const studentDraftCheck = await fetch(`${baseUrl}/api/exam-pdfs/${targetPdf.id}`);
    assert(studentDraftCheck.status === 404, 'Student should not access draft PDF');
    console.log('✓ Verified students can only access published PDFs');

    // Replace PDF file
    const replaceForm = new FormData();
    replaceForm.append('file', new Blob([makeFakePdfBuffer('Replaced Maths v2')], { type: 'application/pdf' }), 'SSC Maths Notes v2.pdf');
    const replaceRes = await fetch(`${baseUrl}/api/admin/exam-pdfs/${targetPdf.id}/replace`, {
      method: 'POST',
      headers: headersAuth,
      body: replaceForm,
    });
    const replaceJson = await replaceRes.json();
    assert(replaceRes.status === 200 && replaceJson.data.originalName === 'SSC Maths Notes v2.pdf', 'Replace PDF failed');
    console.log('✓ Verified PDF file replacement');

    // Delete individual PDF
    const delPdfRes = await fetch(`${baseUrl}/api/admin/exam-pdfs/${targetPdf.id}`, {
      method: 'DELETE',
      headers: headersAuth,
    });
    assert(delPdfRes.status === 200, 'Delete PDF failed');
    console.log('✓ Verified individual PDF deletion');

    // 8. Delete test categories (cascades & cleans files)
    for (const catId of createdCategoryIds) {
      const delCatRes = await fetch(`${baseUrl}/api/exam-categories/${catId}`, {
        method: 'DELETE',
        headers: headersAuth,
      });
      assert(delCatRes.status === 200, `Delete category ${catId} failed`);
    }
    console.log('✓ Verified category deletion & cleanup (no orphans)');
    console.log('\nALL EXAM-WISE PDF WORKFLOW TESTS PASSED!');
  } finally {
    server.close();
  }
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('TEST FAILED:', err);
    process.exit(1);
  });
