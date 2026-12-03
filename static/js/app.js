/**
 * MAIN APP CONTROLLER - 7090324 THIẾT KẾ MẠCH IN
 * - Giao đề tự động theo MSSV: lấy 2 chữ số cuối chia 7 lấy dư (1-6 -> Đề 01-06; dư 0 -> Đề 06)
 * - Sinh viên upload 5 ô file lên Google Drive (thư mục Họ tên_MSSV)
 * - Chức năng kiểm tra, chấm thử & chấm điểm theo chuẩn IPC nằm hoàn toàn trong Trang Giảng Viên
 * - Đồng bộ kết quả từ xa qua Firebase Realtime Database (GitHub Pages: pcb.sr89.me)
 */

document.addEventListener('DOMContentLoaded', () => {
    const DEFAULT_FIREBASE_DB_URL = 'https://fpga-tangnano9k-default-rtdb.asia-southeast1.firebasedatabase.app';
    const DEFAULT_GAS_URL = 'https://script.google.com/macros/s/AKfycbw4Zq_qquuU0Rs5yOfasG-GtNlWlGcr_xEr5s7NymAA12uf6BU18u6DgEOGBTF5ASzI/exec';
    const FIREBASE_PCB_NODE = 'pcb_7090324_submissions';

    const GAS_SOURCE_TEMPLATE = `const ROOT_FOLDER_ID = '1skEPjSOQSnhoEoO1HF1t1QeWq1Q_lfgt';
function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
function getOrCreateSubFolder(parentFolder, folderName) {
  const cleanName = String(folderName || 'Unknown').replace(/[\\\\/:*?"<>|]/g, '_').trim();
  const it = parentFolder.getFoldersByName(cleanName);
  return it.hasNext() ? it.next() : parentFolder.createFolder(cleanName);
}
function upsertFile(folder, fileName, blob) {
  const existing = folder.getFilesByName(fileName);
  while (existing.hasNext()) existing.next().setTrashed(true);
  return folder.createFile(blob).setName(fileName);
}
function doGet(e) {
  try {
    const params = (e && e.parameter) || {};
    const action = params.action || 'ping';
    if (action === 'getFile') {
      const file = DriveApp.getFileById(params.fileId);
      const blob = file.getBlob();
      const bytes = blob.getBytes();
      if (bytes.length > 22 * 1024 * 1024) return jsonResponse({ status: 'error', message: 'File quá lớn (>22MB)', fileUrl: file.getUrl() });
      return jsonResponse({ status: 'ok', fileId: file.getId(), fileName: file.getName(), mimeType: blob.getContentType() || 'application/octet-stream', sizeBytes: bytes.length, fileUrl: file.getUrl(), base64Data: Utilities.base64Encode(bytes) });
    }
    if (action === 'listFiles') {
      const folder = DriveApp.getFolderById(params.folderId || ROOT_FOLDER_ID);
      const files = [];
      const it = folder.getFiles();
      while (it.hasNext()) { const f = it.next(); files.push({ fileId: f.getId(), fileName: f.getName(), mimeType: f.getMimeType(), sizeBytes: f.getSize(), fileUrl: f.getUrl() }); }
      return jsonResponse({ status: 'ok', folderId: folder.getId(), folderName: folder.getName(), folderUrl: folder.getUrl(), files: files });
    }
    const root = DriveApp.getFolderById(ROOT_FOLDER_ID);
    return jsonResponse({ status: 'ok', message: 'Kết nối Google Drive thành công!', folderId: ROOT_FOLDER_ID, folderName: root.getName(), folderUrl: root.getUrl() });
  } catch (err) {
    return jsonResponse({ status: 'error', message: err.toString() });
  }
}
function doPost(e) {
  try {
    const data = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const action = data.action || 'initSubmission';
    const root = DriveApp.getFolderById(ROOT_FOLDER_ID);
    if (action === 'ping') return jsonResponse({ status: 'ok', folderId: ROOT_FOLDER_ID, folderName: root.getName(), folderUrl: root.getUrl() });
    if (action === 'initSubmission') {
      const studentFolder = getOrCreateSubFolder(root, (data.studentName || 'SinhVien').trim() + '_' + (data.studentId || '000000').trim());
      const examFolder = getOrCreateSubFolder(studentFolder, 'De_' + String(data.examId || '01').padStart(2, '0') + (data.examCode ? '_MaDe_' + data.examCode : ''));
      return jsonResponse({ status: 'ok', studentFolderId: studentFolder.getId(), studentFolderUrl: studentFolder.getUrl(), examFolderId: examFolder.getId(), examFolderUrl: examFolder.getUrl() });
    }
    if (action === 'uploadFile') {
      const folder = DriveApp.getFolderById(data.folderId);
      const finalName = (data.prefix ? data.prefix + '_' : '') + (data.fileName || 'file').replace(/[\\\\/:*?"<>|]/g, '_');
      const blob = Utilities.newBlob(Utilities.base64Decode(data.base64Data || ''), data.mimeType || 'application/octet-stream', finalName);
      const created = upsertFile(folder, finalName, blob);
      return jsonResponse({ status: 'ok', fileId: created.getId(), fileName: created.getName(), fileUrl: created.getUrl() });
    }
    if (action === 'saveReport') {
      const folder = DriveApp.getFolderById(data.folderId);
      if (data.reportText) upsertFile(folder, '06_Bao_Cao_Cham_Diem_IPC.txt', Utilities.newBlob(data.reportText, 'text/plain;charset=utf-8', '06_Bao_Cao_Cham_Diem_IPC.txt'));
      if (data.reportJson) upsertFile(folder, '06_Ket_Qua_IPC.json', Utilities.newBlob(JSON.stringify(data.reportJson, null, 2), 'application/json;charset=utf-8', '06_Ket_Qua_IPC.json'));
      return jsonResponse({ status: 'ok', folderUrl: folder.getUrl() });
    }
    return jsonResponse({ status: 'error', message: 'Unknown action' });
  } catch (err) {
    return jsonResponse({ status: 'error', message: err.toString() });
  }
}`;

    const state = {
        student: JSON.parse(localStorage.getItem('pcb_student')) || null,
        currentExamId: 1,
        slots: {
            schematic: [],
            layout: [],
            bom: [],
            gerber: [],
            project: []
        },
        lastRecord: JSON.parse(localStorage.getItem('pcb_last_record')) || null,
        localSubmissions: JSON.parse(localStorage.getItem('pcb_local_submissions')) || {},
        teacherUnlocked: false,
        hasFlaskBackend: false,
        cachedSubmissions: [],
        fileBytesCache: {},
        autoRefreshTimer: null,
        autoRefreshCountdownSec: 10
    };

    function escapeHtml(text) {
        if (text === null || text === undefined) return '';
        return String(text)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    /**
     * Lấy 2 chữ số cuối của Mã SV chia cho 7 lấy số dư -> Mã đề (1..6; nếu dư 0 quy đổi Đề 06)
     */
    function assignExamByStudentId(studentId) {
        const digits = String(studentId || '').replace(/\D/g, '');
        if (digits.length < 2) {
            return { valid: false, lastTwoStr: '', lastTwo: 0, remainder: 1, examId: 1 };
        }
        const lastTwoStr = digits.slice(-2);
        const lastTwo = parseInt(lastTwoStr, 10);
        const remainder = lastTwo % 7;
        const examId = remainder === 0 ? 6 : remainder;
        return { valid: true, lastTwoStr, lastTwo, remainder, examId };
    }

    function getSysConfig() {
        const savedGas = (localStorage.getItem('pcb_gas_url') || '').trim();
        const savedFb = (localStorage.getItem('pcb_firebase_url') || '').trim().replace(/\/+$/, '');
        return {
            gasUrl: savedGas || DEFAULT_GAS_URL,
            firebaseUrl: savedFb || DEFAULT_FIREBASE_DB_URL,
            geminiKey: (localStorage.getItem('pcb_gemini_key') || '').trim()
        };
    }

    function applyQueryParams() {
        try {
            const params = new URLSearchParams(window.location.search);
            const gas = params.get('gas');
            const db = params.get('db');
            if (gas) localStorage.setItem('pcb_gas_url', gas.trim());
            if (db) localStorage.setItem('pcb_firebase_url', db.trim().replace(/\/+$/, ''));
        } catch (_) {}
    }

    async function checkCloudStatusOnStartup() {
        const badge = document.getElementById('cloudStatusBadge');
        const pill = document.getElementById('teacherCloudStatusPill');
        const { firebaseUrl } = getSysConfig();
        if (!firebaseUrl) {
            if (badge) { badge.className = 'badge badge-medium'; badge.textContent = '⚠️ Cloud: Chưa cấu hình'; }
            if (pill) { pill.className = 'badge badge-medium'; pill.textContent = '⚠️ Chưa cấu hình Cloud'; }
            return;
        }
        try {
            const r = await fetch(`${firebaseUrl}/${FIREBASE_PCB_NODE}.json?shallow=true`, { cache: 'no-store' });
            if (r.ok) {
                if (badge) { badge.className = 'badge badge-easy'; badge.textContent = '☁️ Cloud: Đã kết nối'; }
                if (pill) { pill.className = 'badge badge-easy'; pill.textContent = '☁️ Cloud Realtime: Đã kết nối'; }
            } else {
                if (badge) { badge.className = 'badge badge-hard'; badge.textContent = `⚠️ Cloud lỗi (${r.status})`; }
                if (pill) { pill.className = 'badge badge-hard'; pill.textContent = `⚠️ Lỗi kết nối Cloud (${r.status})`; }
            }
        } catch (_) {
            if (badge) { badge.className = 'badge badge-medium'; badge.textContent = '⚠️ Offline / Cục bộ'; }
            if (pill) { pill.className = 'badge badge-medium'; pill.textContent = '⚠️ Không có mạng (Chế độ cục bộ)'; }
        }
    }

    async function detectBackend() {
        if (!window.location.protocol.startsWith('http')) {
            state.hasFlaskBackend = false;
            updateGasIndicator();
            return;
        }
        try {
            const resp = await fetch('/api/health', { cache: 'no-store' });
            if (resp.ok) {
                const data = await resp.json();
                if (data.status === 'ok') {
                    state.hasFlaskBackend = true;
                    const cfgResp = await fetch('/api/config');
                    if (cfgResp.ok) {
                        const cfg = await cfgResp.json();
                        if (cfg.gas_url && !localStorage.getItem('pcb_gas_url')) {
                            localStorage.setItem('pcb_gas_url', cfg.gas_url);
                        }
                        if (cfg.firebase_url && !localStorage.getItem('pcb_firebase_url')) {
                            localStorage.setItem('pcb_firebase_url', cfg.firebase_url);
                        }
                    }
                }
            }
        } catch (_) {
            state.hasFlaskBackend = false;
        }
        updateGasIndicator();
    }

    function updateGasIndicator() {
        const el = document.getElementById('gasConfigIndicator');
        if (!el) return;
        const { gasUrl } = getSysConfig();
        if (gasUrl) {
            el.innerHTML = '<span class="badge badge-easy">✓ Đã kết nối Google Drive tự động</span>';
        } else {
            el.innerHTML = '<span class="badge badge-medium">⚠️ Chưa có đường dẫn Google Drive</span>';
        }
    }

    function getCurrentExam() {
        return PCB_EXAMS.find(e => e.id === state.currentExamId) || PCB_EXAMS[0];
    }

    // ---------------------------------------------------------
    // 1. LOGIN MODAL (AUTO ASSIGN EXAM BY MSSV % 7)
    // ---------------------------------------------------------
    function initLogin() {
        const modal = document.getElementById('loginModal');
        const form = document.getElementById('loginForm');
        const courseInput = document.getElementById('inputCourseCode');
        const idInput = document.getElementById('inputStudentId');
        const previewEl = document.getElementById('loginExamPreview');

        if (courseInput) {
            courseInput.value = COURSE_INFO.displayLabel;
            courseInput.readOnly = true;
        }

        function updateLoginPreview() {
            if (!idInput || !previewEl) return;
            const info = assignExamByStudentId(idInput.value);
            if (!info.valid && idInput.value.trim()) {
                previewEl.textContent = 'Mã sinh viên cần có ít nhất 2 chữ số.';
            } else {
                previewEl.textContent = '';
            }
        }

        idInput?.addEventListener('input', updateLoginPreview);

        function refreshStudentHeader() {
            if (!state.student) return;
            const info = assignExamByStudentId(state.student.id);
            state.currentExamId = info.examId;
            state.student.examMeta = info;
            localStorage.setItem('pcb_current_exam', String(state.currentExamId));

            const nameEl = document.getElementById('studentNameDisplay');
            const idEl = document.getElementById('studentIdDisplay');
            const avatarEl = document.getElementById('studentAvatar');
            const folderPreview = `${state.student.name}_${state.student.id}`;
            if (nameEl) nameEl.textContent = state.student.name;
            if (idEl) idEl.textContent = `MSV: ${state.student.id} | HP: ${COURSE_INFO.code}`;
            if (avatarEl) {
                const parts = state.student.name.trim().split(/\s+/);
                avatarEl.textContent = (parts[parts.length - 1] || 'SV').slice(0, 2).toUpperCase();
            }
            const sbPrev = document.getElementById('sidebarTargetFolderPreview');
            const inPrev = document.getElementById('inlineFolderNamePreview');
            if (sbPrev) sbPrev.textContent = folderPreview;
            if (inPrev) inPrev.textContent = folderPreview;
        }

        if (state.student && state.student.name && state.student.id) {
            modal.style.display = 'none';
            refreshStudentHeader();
        } else {
            modal.style.display = 'flex';
        }

        form?.addEventListener('submit', (e) => {
            e.preventDefault();
            const name = document.getElementById('inputStudentName').value.trim();
            const id = document.getElementById('inputStudentId').value.trim();
            const info = assignExamByStudentId(id);
            if (!name || !info.valid) {
                alert('Vui lòng nhập đầy đủ Họ tên và Mã sinh viên hợp lệ (có ít nhất 2 chữ số)!');
                return;
            }
            state.student = { name, id, courseCode: COURSE_INFO.displayLabel, examMeta: info };
            state.currentExamId = info.examId;
            localStorage.setItem('pcb_student', JSON.stringify(state.student));
            localStorage.setItem('pcb_current_exam', String(state.currentExamId));
            modal.style.display = 'none';
            refreshStudentHeader();
            renderAssignedExamSidebar();
            renderExamDetail();

            // Hiện biên nhận nếu SV này đã nộp bài cho đề này
            const subKey = `${ipcGraderEngine.stripAccents(id)}_de${String(info.examId).padStart(2, '0')}`;
            if (state.localSubmissions[subKey]) {
                renderStudentReceipt(state.localSubmissions[subKey]);
            } else {
                document.getElementById('studentReceiptContainer').innerHTML = '';
            }
        });

        document.getElementById('btnLogout')?.addEventListener('click', () => {
            if (state.student) {
                document.getElementById('inputStudentName').value = state.student.name || '';
                document.getElementById('inputStudentId').value = state.student.id || '';
                updateLoginPreview();
            }
            modal.style.display = 'flex';
        });
    }

    // ---------------------------------------------------------
    // 2. NAVIGATION & TEACHER PIN
    // ---------------------------------------------------------
    function switchTab(targetId) {
        if (targetId === 'teacher' && !state.teacherUnlocked) {
            document.getElementById('teacherPinModal').style.display = 'flex';
            return;
        }
        document.querySelectorAll('.nav-tab').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.target === targetId);
        });
        document.querySelectorAll('.tab-content').forEach(sec => {
            sec.classList.toggle('active', sec.id === targetId);
        });
        if (targetId === 'teacher') {
            loadTeacherSubmissions();
        }
    }

    function initNavigation() {
        document.querySelectorAll('.nav-tab').forEach(btn => {
            btn.addEventListener('click', () => switchTab(btn.dataset.target));
        });

        const pinModal = document.getElementById('teacherPinModal');
        document.getElementById('teacherPinForm')?.addEventListener('submit', (e) => {
            e.preventDefault();
            const pin = document.getElementById('inputTeacherPin').value.trim();
            if (pin === '123456' || pin === 'humg2026' || pin === 'sy') {
                state.teacherUnlocked = true;
                pinModal.style.display = 'none';
                switchTab('teacher');
            } else {
                alert('Mã PIN không đúng! Liên hệ ThS. Nguyễn Tiến Sỹ.');
            }
        });
        document.getElementById('btnCancelTeacherPin')?.addEventListener('click', () => {
            pinModal.style.display = 'none';
        });
    }

    // ---------------------------------------------------------
    // 3. ASSIGNED EXAM SIDEBAR & SPECIFICATION RENDERING
    // ---------------------------------------------------------
    function renderAssignedExamSidebar() {
        const box = document.getElementById('assignedExamSidebarInfo');
        if (!box) return;
        const ex = getCurrentExam();
        const info = state.student ? assignExamByStudentId(state.student.id) : { valid: true, lastTwoStr: '01', lastTwo: 1, remainder: 1, examId: 1 };
        const subKey = state.student ? `${ipcGraderEngine.stripAccents(state.student.id)}_de${String(ex.id).padStart(2, '0')}` : '';
        const isSubmitted = Boolean(state.localSubmissions[subKey]);

        box.innerHTML = `
            <div style="background:#eff6ff; border:1.5px solid #93c5fd; border-radius:10px; padding:0.85rem;">
                <div style="font-size:0.74rem; color:#1e40af; font-weight:700; text-transform:uppercase;">Đề thi được giao</div>
                <div style="font-size:1.35rem; font-weight:800; color:#1d4ed8; margin-top:2px;">Đề ${ex.code}</div>
                <div style="font-size:0.8rem; font-weight:700; color:var(--text-main); margin-top:4px;">${escapeHtml(ex.shortName)}</div>
                <div style="font-size:0.76rem; color:var(--text-muted); margin-top:6px; line-height:1.45; background:#ffffff; padding:6px 8px; border-radius:6px; border:1px solid #dbeafe;">
                    <div>• Kích thước PCB: <strong>${ex.targetWidthMm} × ${ex.targetHeightMm} mm</strong></div>
                    <div>• Thời gian: <strong>${ex.duration}</strong></div>
                </div>
                <div style="margin-top:8px;">
                    <span class="badge ${isSubmitted ? 'badge-easy' : 'badge-medium'}" style="width:100%; justify-content:center; padding:5px;">
                        ${isSubmitted ? '✓ Đã nộp bài lên Google Drive' : '○ Chưa nộp bài'}
                    </span>
                </div>
            </div>
        `;
    }

    function renderExamDetail() {
        const ex = getCurrentExam();
        document.getElementById('examCodeBadge').textContent = `Mã đề: ${ex.code}`;
        document.getElementById('examSizeBadge').textContent = `Kích thước: ${ex.targetWidthMm} × ${ex.targetHeightMm} mm`;
        document.getElementById('examDurationBadge').textContent = `⏱️ ${ex.duration}`;
        document.getElementById('examTitleDisplay').textContent = ex.title;
        document.getElementById('examSourceDisplay').textContent = `Tham chiếu: ${ex.source}`;

        const schImg = document.getElementById('examSchematicImg');
        schImg.src = ex.schematicImg;
        schImg.onclick = () => openImageZoom(ex.schematicImg);

        const refImg = document.getElementById('examRefImg');
        if (refImg) {
            refImg.src = ex.refImg || '';
            refImg.onclick = () => openImageZoom(ex.refImg);
        }

        const sizeImg = document.getElementById('examSizeImg');
        sizeImg.src = ex.sizeImg;

        const fpBody = document.getElementById('examFootprintTableBody');
        if (fpBody) {
            fpBody.innerHTML = (ex.footprintSpecs || []).map(row => `
                <tr>
                    <td><strong>${escapeHtml(row.part)}</strong></td>
                    <td><span class="badge badge-blue">${escapeHtml(row.fp)}</span></td>
                </tr>
            `).join('');
        }

        document.getElementById('examConstraintsList').innerHTML = ex.constraints
            .map(c => `<li>${escapeHtml(c)}</li>`).join('');
        document.getElementById('examExpectedPartsList').innerHTML = ex.expectedPartLabels
            .map(p => `<li>${escapeHtml(p)}</li>`).join('');
    }

    function openImageZoom(src) {
        if (!src) return;
        const modal = document.getElementById('imageZoomModal');
        const img = document.getElementById('zoomedImgTag');
        img.src = src;
        modal.style.display = 'flex';
    }

    // ---------------------------------------------------------
    // 4. 5-SLOT FILE UPLOAD MANAGEMENT
    // ---------------------------------------------------------
    function renderSlotUI(slotName) {
        const files = state.slots[slotName] || [];
        const card = document.querySelector(`.upload-slot-card[data-slot="${slotName}"]`);
        const badge = document.getElementById(`badge-${slotName}`);
        const listEl = document.getElementById(`list-${slotName}`);
        const thumbsEl = document.getElementById(`thumbs-${slotName}`);

        if (card) card.classList.toggle('has-file', files.length > 0);
        if (badge) {
            badge.className = `badge ${files.length ? 'badge-easy' : 'badge-medium'}`;
            badge.textContent = files.length ? `✓ ${files.length} file` : 'Chưa chọn';
        }

        if (listEl) {
            listEl.innerHTML = files.map((f, idx) => `
                <div class="slot-file-item">
                    <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${escapeHtml(f.name)}">
                        📄 ${escapeHtml(f.name)} (${(f.size / 1024).toFixed(1)} KB)
                    </span>
                    <button type="button" class="btn-remove-file" data-slot="${slotName}" data-idx="${idx}" style="border:none; background:transparent; color:#dc2626; cursor:pointer; font-weight:700;">✕</button>
                </div>
            `).join('');
            listEl.querySelectorAll('.btn-remove-file').forEach(btn => {
                btn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const s = btn.dataset.slot;
                    const i = Number(btn.dataset.idx);
                    state.slots[s].splice(i, 1);
                    renderSlotUI(s);
                });
            });
        }

        if (thumbsEl) {
            thumbsEl.innerHTML = '';
            files.forEach(f => {
                if (f.type.startsWith('image/')) {
                    const img = document.createElement('img');
                    const url = URL.createObjectURL(f);
                    img.src = url;
                    img.title = f.name;
                    img.onclick = () => openImageZoom(url);
                    thumbsEl.appendChild(img);
                }
            });
        }
    }

    function initUploadSlots() {
        const slotNames = ['schematic', 'layout', 'bom', 'gerber', 'project'];
        slotNames.forEach(slotName => {
            const input = document.getElementById(`file-${slotName}`);
            const card = document.querySelector(`.upload-slot-card[data-slot="${slotName}"]`);

            input?.addEventListener('change', (e) => {
                const picked = Array.from(e.target.files || []);
                if (!picked.length) return;
                if (slotName === 'bom') state.slots[slotName] = [picked[0]];
                else state.slots[slotName].push(...picked);
                input.value = '';
                renderSlotUI(slotName);
            });

            if (card) {
                card.addEventListener('dragover', (e) => {
                    e.preventDefault();
                    card.classList.add('drag-over');
                });
                card.addEventListener('dragleave', () => card.classList.remove('drag-over'));
                card.addEventListener('drop', (e) => {
                    e.preventDefault();
                    card.classList.remove('drag-over');
                    const dropped = Array.from(e.dataTransfer?.files || []);
                    if (!dropped.length) return;
                    if (slotName === 'bom') state.slots[slotName] = [dropped[0]];
                    else state.slots[slotName].push(...dropped);
                    renderSlotUI(slotName);
                });
            }
        });

        document.getElementById('btnClearAllUploads')?.addEventListener('click', () => {
            slotNames.forEach(s => {
                state.slots[s] = [];
                renderSlotUI(s);
            });
            document.getElementById('studentReceiptContainer').innerHTML = '';
        });
    }

    // ---------------------------------------------------------
    // 5. GOOGLE DRIVE UPLOAD + SILENT EVALUATION FOR TEACHER
    // ---------------------------------------------------------
    function setProgress(visible, text = '', pct = 0) {
        const box = document.getElementById('uploadProgressBox');
        const txt = document.getElementById('uploadProgressText');
        const pctEl = document.getElementById('uploadProgressPct');
        const bar = document.getElementById('uploadProgressBar');
        if (!box) return;
        box.style.display = visible ? 'block' : 'none';
        if (txt) txt.textContent = text;
        if (pctEl) pctEl.textContent = `${Math.round(pct)}%`;
        if (bar) bar.style.width = `${Math.round(pct)}%`;
    }

    async function uploadAllToGoogleDrive(gasUrl, record) {
        const initResp = await fetch(gasUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify({
                action: 'initSubmission',
                studentName: record.student_name,
                studentId: record.student_id,
                courseCode: COURSE_INFO.code,
                examId: record.exam_id,
                examCode: record.exam_code,
                examTitle: record.exam_title
            })
        });
        const initData = await initResp.json();
        if (initData.status !== 'ok') {
            throw new Error(initData.message || 'Không khởi tạo được thư mục trên Google Drive');
        }

        const folderId = initData.examFolderId || initData.studentFolderId;
        record.exam_folder_id = folderId;
        const allUploads = [];
        const prefixMap = {
            schematic: '01_Schematic',
            layout: '02_Layout',
            bom: '03_BoM',
            gerber: '04_Gerber',
            project: '05_Project'
        };
        Object.keys(prefixMap).forEach(slotKey => {
            (state.slots[slotKey] || []).forEach((file, idx) => {
                allUploads.push({ file, slotKey, idx, prefix: prefixMap[slotKey] });
            });
        });

        for (let i = 0; i < allUploads.length; i++) {
            const { file, slotKey, idx, prefix } = allUploads[i];
            const pct = 30 + ((i + 1) / Math.max(1, allUploads.length)) * 60;
            setProgress(true, `Đang tải lên Google Drive (${i + 1}/${allUploads.length}): ${file.name}`, pct);
            const b64 = await ipcGraderEngine.fileToBase64(file);
            const upResp = await fetch(gasUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                body: JSON.stringify({
                    action: 'uploadFile',
                    folderId,
                    prefix,
                    fileName: file.name,
                    mimeType: file.type || 'application/octet-stream',
                    base64Data: b64
                })
            });
            const upData = await upResp.json();
            if (upData.status !== 'ok') {
                throw new Error(`Lỗi upload ${file.name}: ${upData.message}`);
            }
            if (record.files && record.files[slotKey] && record.files[slotKey][idx]) {
                record.files[slotKey][idx].fileId = upData.fileId;
                record.files[slotKey][idx].fileUrl = upData.fileUrl;
                record.files[slotKey][idx].saved_name = upData.fileName;
            }
        }

        return initData.studentFolderUrl || initData.examFolderUrl || COURSE_INFO.driveFolderUrl;
    }

    async function syncSubmissionToFirebase(record) {
        const { firebaseUrl } = getSysConfig();
        if (!firebaseUrl) return;
        const compact = {
            submission_id: record.submission_id,
            student_name: record.student_name,
            student_id: record.student_id,
            course_code: COURSE_INFO.displayLabel,
            exam_id: record.exam_id,
            exam_code: record.exam_code,
            exam_title: record.exam_title,
            notes: record.notes,
            submitted_at: record.submitted_at,
            drive_folder_url: record.drive_folder_url,
            exam_folder_id: record.exam_folder_id || '',
            files: record.files,
            grade: record.grade,
            teacher_eval: record.teacher_eval || null
        };
        try {
            await fetch(`${firebaseUrl}/${FIREBASE_PCB_NODE}/${encodeURIComponent(record.submission_id)}.json`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(compact)
            });
            checkCloudStatusOnStartup();
        } catch (err) {
            console.warn('Firebase sync error:', err);
        }
    }

    function renderStudentReceipt(record) {
        const container = document.getElementById('studentReceiptContainer');
        if (!container || !record) return;
        const f = record.files || {};
        const countFiles = ['schematic', 'layout', 'bom', 'gerber', 'project']
            .map(k => (f[k] || []).length)
            .reduce((a, b) => a + b, 0);

        container.innerHTML = `
            <div class="grade-result-card pass">
                <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
                    <div>
                        <span class="badge badge-easy">✅ NỘP BÀI THÀNH CÔNG</span>
                        <h3 style="font-size:1.1rem; margin-top:6px; color:#065f46;">
                            Hồ sơ thiết kế của sinh viên ${escapeHtml(record.student_name)} (${escapeHtml(record.student_id)}) đã được lưu trữ!
                        </h3>
                        <p style="font-size:0.84rem; color:var(--text-muted); margin-top:4px;">
                            Đề thi: <strong>${escapeHtml(record.exam_title)}</strong> • Thời gian nộp: <strong>${new Date(record.submitted_at).toLocaleString('vi-VN')}</strong> • Tổng số file đã tải: <strong>${countFiles} file</strong>.
                        </p>
                        <p style="font-size:0.82rem; color:var(--accent-blue); margin-top:4px;">
                            Bài làm đã được chuyển về hệ thống quản lý của Giảng viên để kiểm tra và chấm điểm theo tiêu chuẩn IPC.
                        </p>
                    </div>
                    ${record.drive_folder_url ? `
                        <a href="${escapeHtml(record.drive_folder_url)}" target="_blank" class="btn-primary" style="background:#15803d; text-decoration:none;">
                            📁 Xem Thư Mục Drive Đã Tạo ↗
                        </a>
                    ` : ''}
                </div>
            </div>
        `;
    }

    async function handleStudentSubmit() {
        if (!state.student || !state.student.name || !state.student.id) {
            alert('Vui lòng đăng nhập thông tin sinh viên trước!');
            document.getElementById('loginModal').style.display = 'flex';
            return;
        }
        const totalSelected = Object.values(state.slots).reduce((acc, arr) => acc + arr.length, 0);
        if (totalSelected === 0) {
            alert('Vui lòng chọn file vào các ô trước khi nộp bài!');
            return;
        }
        const missingSlots = ['schematic', 'layout', 'bom', 'gerber', 'project']
            .filter(k => (state.slots[k] || []).length === 0);
        if (missingSlots.length > 0) {
            const okProceed = confirm(`Bạn còn thiếu ${missingSlots.length} ô chưa upload (${missingSlots.join(', ')}). Bạn vẫn muốn nộp bài?`);
            if (!okProceed) return;
        }

        const exam = getCurrentExam();
        const notes = document.getElementById('inputDesignNotes').value.trim();
        const { gasUrl, geminiKey } = getSysConfig();
        const btnSubmit = document.getElementById('btnSubmitToDrive');
        btnSubmit.disabled = true;

        try {
            setProgress(true, 'Đang kiểm tra hồ sơ thiết kế và chuẩn bị tải lên Google Drive...', 15);
            let record;

            if (state.hasFlaskBackend) {
                const fd = new FormData();
                fd.append('student_name', state.student.name);
                fd.append('student_id', state.student.id);
                fd.append('student_class', COURSE_INFO.displayLabel);
                fd.append('course_code', COURSE_INFO.code);
                fd.append('exam_id', String(exam.id));
                fd.append('notes', notes);
                if (geminiKey) fd.append('gemini_api_key', geminiKey);

                (state.slots.schematic || []).forEach(f => fd.append('schematic_img', f));
                (state.slots.layout || []).forEach(f => fd.append('layout_img', f));
                if ((state.slots.bom || [])[0]) fd.append('bom_file', state.slots.bom[0]);
                (state.slots.gerber || []).forEach(f => fd.append('gerber_file', f));
                (state.slots.project || []).forEach(f => fd.append('project_file', f));

                const resp = await fetch('/api/submit', { method: 'POST', body: fd });
                const data = await resp.json();
                if (data.status !== 'ok') throw new Error(data.message || 'Lỗi server khi xử lý bài nộp');
                record = data.record;
            } else {
                const grade = await ipcGraderEngine.gradeClientSide(
                    exam, state.student.name, state.student.id, state.slots, notes, geminiKey
                );
                const subId = `${ipcGraderEngine.stripAccents(state.student.id)}_de${String(exam.id).padStart(2, '0')}`;
                record = {
                    submission_id: subId,
                    student_name: state.student.name,
                    student_id: state.student.id,
                    course_code: COURSE_INFO.displayLabel,
                    exam_id: exam.id,
                    exam_code: exam.code,
                    exam_title: exam.title,
                    notes,
                    submitted_at: new Date().toISOString(),
                    drive_folder_url: COURSE_INFO.driveFolderUrl,
                    files: {
                        schematic: state.slots.schematic.map(f => ({ orig_name: f.name, size_kb: Math.round(f.size / 1024) })),
                        layout: state.slots.layout.map(f => ({ orig_name: f.name, size_kb: Math.round(f.size / 1024) })),
                        bom: state.slots.bom.map(f => ({ orig_name: f.name, size_kb: Math.round(f.size / 1024) })),
                        gerber: state.slots.gerber.map(f => ({ orig_name: f.name, size_kb: Math.round(f.size / 1024) })),
                        project: state.slots.project.map(f => ({ orig_name: f.name, size_kb: Math.round(f.size / 1024) }))
                    },
                    grade
                };
            }

            if (gasUrl) {
                try {
                    const driveUrl = await uploadAllToGoogleDrive(gasUrl, record);
                    record.drive_folder_url = driveUrl;
                    if (state.hasFlaskBackend) {
                        await fetch('/api/update-drive-link', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ submission_id: record.submission_id, drive_folder_url: driveUrl })
                        });
                    }
                } catch (driveErr) {
                    alert('Lỗi khi tải file lên Google Drive: ' + driveErr.message);
                }
            }

            setProgress(true, 'Đang ghi nhận bài nộp lên hệ thống Giảng viên...', 95);
            state.lastRecord = record;
            state.localSubmissions[record.submission_id] = record;
            localStorage.setItem('pcb_last_record', JSON.stringify(record));
            localStorage.setItem('pcb_local_submissions', JSON.stringify(state.localSubmissions));

            await syncSubmissionToFirebase(record);
            renderStudentReceipt(record);
            renderAssignedExamSidebar();
            setProgress(false);
        } catch (err) {
            setProgress(false);
            alert('Có lỗi xảy ra: ' + err.message);
        } finally {
            btnSubmit.disabled = false;
        }
    }

    // ---------------------------------------------------------
    // 6. IPC CALCULATOR & REFERENCE TAB
    // ---------------------------------------------------------
    function initIpcTab() {
        const curEl = document.getElementById('calcCurrent');
        const ozEl = document.getElementById('calcCopper');
        const tmpEl = document.getElementById('calcTemp');
        const layEl = document.getElementById('calcLayer');
        const resEl = document.getElementById('calcResultDisplay');

        function updateCalc() {
            const r = ipcGraderEngine.calcIpc2152TraceWidth(
                curEl.value, Number(ozEl.value), Number(tmpEl.value), layEl.value === 'external'
            );
            resEl.textContent = `${r.widthMm} mm (${r.widthMils} mil)`;
        }
        [curEl, ozEl, tmpEl, layEl].forEach(el => el?.addEventListener('input', updateCalc));
        updateCalc();

        const refGrid = document.getElementById('ipcRefGrid');
        if (refGrid) {
            refGrid.innerHTML = IPC_STANDARDS_REF.map(std => `
                <div class="ipc-card">
                    <span class="badge badge-blue" style="margin-bottom:6px;">${escapeHtml(std.code)}</span>
                    <h3>${escapeHtml(std.title)}</h3>
                    <ul>${std.items.map(it => `<li>${escapeHtml(it)}</li>`).join('')}</ul>
                </div>
            `).join('');
        }
    }

    // ---------------------------------------------------------
    // 7. TEACHER DASHBOARD, GRADING, TESTER & SYSTEM SETTINGS
    // ---------------------------------------------------------
    function renderGradeBreakdownHtml(grade) {
        if (!grade) return '';
        const gerber = grade.metrics?.gerber || {};
        const bom = grade.metrics?.bom || {};
        const proj = grade.metrics?.project || {};
        const circleBg = grade.score_100 >= 80 ? 'linear-gradient(135deg, #059669, #0d9488)' :
                         grade.score_100 >= 50 ? 'linear-gradient(135deg, #2563eb, #0284c7)' :
                         'linear-gradient(135deg, #dc2626, #b91c1c)';
        const checksHtml = (grade.checks || []).map(c => `
            <div class="grade-check-item ${c.pass ? 'ok' : 'warn'}">
                <div style="display:flex; justify-content:space-between; gap:8px; font-weight:700;">
                    <span>${c.pass ? '✅' : '⚠️'} ${escapeHtml(c.standard)}</span>
                    <span class="badge ${c.pass ? 'badge-easy' : 'badge-hard'}">${escapeHtml(c.points || '')}</span>
                </div>
                <div style="font-weight:600; color:var(--text-main); margin-top:3px;">${escapeHtml(c.name)}</div>
                <div style="color:var(--text-muted); margin-top:2px;">${escapeHtml(c.msg)}</div>
            </div>
        `).join('');

        return `
            <div class="grade-result-card ${grade.isPass ? 'pass' : 'fail'}" style="margin-top:0.5rem;">
                <div style="display:flex; gap:1rem; align-items:center; flex-wrap:wrap;">
                    <div class="grade-score-circle" style="background:${circleBg};">
                        <span style="font-size:1.55rem; line-height:1;">${grade.score_10}</span>
                        <span style="font-size:0.7rem; opacity:0.9;">/ 10 điểm</span>
                    </div>
                    <div style="flex:1; min-width:240px;">
                        <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
                            <span class="badge ${grade.isPass ? 'badge-easy' : 'badge-hard'}">${escapeHtml(grade.status)} (${grade.score_100}/100)</span>
                            <span class="badge badge-blue">📐 ${escapeHtml(grade.ai_mode)}</span>
                        </div>
                        <h4 style="font-size:1rem; margin-top:6px; color:var(--text-main);">${escapeHtml(grade.summary)}</h4>
                        <div style="font-size:0.8rem; color:var(--text-muted); margin-top:4px;">
                            <strong>Thông số đo thực tế:</strong>
                            BoM: ${bom.row_count || 0} dòng •
                            Kích thước Gerber: ${gerber.board_width_mm ? `${gerber.board_width_mm}×${gerber.board_height_mm} mm` : 'N/A'} •
                            Min Trace: ${gerber.min_trace_mm ? `${gerber.min_trace_mm} mm` : 'N/A'} •
                            Project files: ${(proj.files_found || []).length}
                        </div>
                    </div>
                </div>
                <div class="grade-checks-grid">${checksHtml}</div>
                ${(grade.improvements || []).length ? `
                    <div style="margin-top:0.85rem; background:#fffbeb; border:1px solid #fde68a; border-radius:8px; padding:0.7rem 0.9rem; font-size:0.82rem;">
                        <strong style="color:#92400e;">💡 Khuyến nghị sửa lỗi theo chuẩn IPC:</strong>
                        <ul style="margin-top:4px; padding-left:1.25rem; color:#78350f;">
                            ${grade.improvements.map(i => `<li>${escapeHtml(i)}</li>`).join('')}
                        </ul>
                    </div>
                ` : ''}
            </div>
        `;
    }

    async function loadTeacherSubmissions() {
        const map = { ...state.localSubmissions };

        if (state.hasFlaskBackend) {
            try {
                const r = await fetch('/api/submissions');
                if (r.ok) {
                    const data = await r.json();
                    (data.submissions || []).forEach(item => {
                        map[item.submission_id] = item;
                    });
                }
            } catch (_) {}
        }

        const { firebaseUrl } = getSysConfig();
        if (firebaseUrl) {
            try {
                const r = await fetch(`${firebaseUrl}/${FIREBASE_PCB_NODE}.json`, { cache: 'no-store' });
                if (r.ok) {
                    const fbData = await r.json();
                    if (fbData && typeof fbData === 'object') {
                        Object.values(fbData).forEach(item => {
                            if (item && item.submission_id) map[item.submission_id] = item;
                        });
                    }
                }
            } catch (_) {}
        }

        state.cachedSubmissions = Object.values(map).sort((a, b) =>
            String(b.submitted_at || '').localeCompare(String(a.submitted_at || ''))
        );
        renderTeacherTable();
    }

    function renderTeacherTable() {
        const tbody = document.getElementById('teacherTableBody');
        if (!tbody) return;
        const q = (document.getElementById('teacherSearchInput')?.value || '').trim().toLowerCase();
        const examFilter = document.getElementById('teacherFilterExam')?.value || 'all';

        const filtered = state.cachedSubmissions.filter(s => {
            if (examFilter !== 'all' && String(s.exam_id) !== examFilter) return false;
            if (q) {
                const text = `${s.student_id} ${s.student_name}`.toLowerCase();
                if (!text.includes(q)) return false;
            }
            return true;
        });

        if (!filtered.length) {
            tbody.innerHTML = '<tr><td colspan="10" style="text-align:center; color:var(--text-subtle);">Chưa có bài nộp nào phù hợp bộ lọc.</td></tr>';
            return;
        }

        tbody.innerHTML = filtered.map((s, idx) => {
            const g = s.grade || {};
            const te = s.teacher_eval || null;
            const gb = g.metrics?.gerber || {};
            const dimStr = gb.board_width_mm ? `${gb.board_width_mm}×${gb.board_height_mm} mm` : 'N/A';
            const driveHref = s.drive_folder_url || COURSE_INFO.driveFolderUrl;
            const teacherScoreHtml = te && te.total_score !== undefined
                ? `<strong style="color:#059669; font-size:0.95rem;">${Number(te.total_score).toFixed(2)}/10</strong>`
                : '<span style="color:var(--text-subtle); font-size:0.78rem;">Chờ chấm</span>';
            const statusText = te?.status || 'Chờ GV chấm';
            const statusCls = statusText === 'Đã chấm' ? 'badge-easy' : (statusText === 'Cần sửa' ? 'badge-hard' : 'badge-medium');
            return `
                <tr>
                    <td>${idx + 1}</td>
                    <td><strong>${escapeHtml(s.student_id)}</strong></td>
                    <td>${escapeHtml(s.student_name)}</td>
                    <td>Đề 0${s.exam_id} (Mã ${escapeHtml(s.exam_code || '')})</td>
                    <td>${escapeHtml(dimStr)}</td>
                    <td><span class="badge badge-blue">${g.score_10 ?? 0}/10</span></td>
                    <td>${teacherScoreHtml}</td>
                    <td><span class="badge ${statusCls}">${escapeHtml(statusText)}</span></td>
                    <td><a href="${escapeHtml(driveHref)}" target="_blank" style="color:var(--accent-blue); font-weight:600;">📁 Mở Drive ↗</a></td>
                    <td>
                        <button type="button" class="btn-primary btn-view-detail" data-sub-id="${escapeHtml(s.submission_id)}" style="padding:4px 10px; font-size:0.76rem;">
                            🔍 Xem &amp; Chấm
                        </button>
                    </td>
                </tr>
            `;
        }).join('');

        tbody.querySelectorAll('.btn-view-detail').forEach(btn => {
            btn.addEventListener('click', () => {
                const sub = state.cachedSubmissions.find(x => x.submission_id === btn.dataset.subId);
                if (sub) openDetailModal(sub);
            });
        });
    }

    function base64ToArrayBuffer(b64) {
        const bin = atob(b64);
        const len = bin.length;
        const bytes = new Uint8Array(len);
        for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
        return bytes.buffer;
    }

    async function fetchSubmissionFileBytes(fileItem) {
        if (!fileItem) return null;
        const cacheKey = fileItem.rel_path || fileItem.fileId || fileItem.orig_name;
        if (state.fileBytesCache[cacheKey]) return state.fileBytesCache[cacheKey];

        if (fileItem.rel_path && state.hasFlaskBackend) {
            try {
                const resp = await fetch(`/api/submissions/file/${encodeURI(fileItem.rel_path)}`);
                if (resp.ok) {
                    const buf = await resp.arrayBuffer();
                    const result = {
                        buffer: buf,
                        mimeType: resp.headers.get('Content-Type') || 'application/octet-stream',
                        fileName: fileItem.orig_name || fileItem.saved_name || 'file'
                    };
                    state.fileBytesCache[cacheKey] = result;
                    return result;
                }
            } catch (_) {}
        }

        const { gasUrl } = getSysConfig();
        if (fileItem.fileId && gasUrl) {
            try {
                const resp = await fetch(`${gasUrl}?action=getFile&fileId=${encodeURIComponent(fileItem.fileId)}`);
                const d = await resp.json();
                if (d.status === 'ok' && d.base64Data) {
                    const result = {
                        buffer: base64ToArrayBuffer(d.base64Data),
                        mimeType: d.mimeType || 'application/octet-stream',
                        fileName: d.fileName || fileItem.orig_name || 'file'
                    };
                    state.fileBytesCache[cacheKey] = result;
                    return result;
                }
            } catch (_) {}
        }
        return null;
    }

    function openDetailModal(sub) {
        const modal = document.getElementById('submissionDetailModal');
        const g = sub.grade || {};
        const examMeta = PCB_EXAMS.find(e => e.id === Number(sub.exam_id)) || PCB_EXAMS[0];
        const curIdx = state.cachedSubmissions.findIndex(x => x.submission_id === sub.submission_id);

        document.getElementById('detailModalTitle').textContent = `${sub.student_name} (${sub.student_id}) — ${sub.exam_title}`;
        document.getElementById('detailModalSubtitle').textContent =
            `Học phần: 7090324 - Thiết kế mạch in | Nộp lúc: ${new Date(sub.submitted_at).toLocaleString('vi-VN')} | Đề xuất tự động: ${g.score_10 ?? 0}/10`;
        const driveBtn = document.getElementById('studioDriveFolderBtn');
        if (driveBtn) driveBtn.href = sub.drive_folder_url || COURSE_INFO.driveFolderUrl;

        const prevBtn = document.getElementById('btnPrevStudentStudio');
        const nextBtn = document.getElementById('btnNextStudentStudio');
        if (prevBtn) {
            prevBtn.disabled = curIdx <= 0;
            prevBtn.onclick = () => { if (curIdx > 0) openDetailModal(state.cachedSubmissions[curIdx - 1]); };
        }
        if (nextBtn) {
            nextBtn.disabled = curIdx < 0 || curIdx >= state.cachedSubmissions.length - 1;
            nextBtn.onclick = () => { if (curIdx < state.cachedSubmissions.length - 1) openDetailModal(state.cachedSubmissions[curIdx + 1]); };
        }

        // Seed teacher rubric scores from saved teacher_eval or auto checks
        const checks = g.checks || [];
        const pickPts = (kw, fallback) => {
            const c = checks.find(x => (x.standard || '').toLowerCase().includes(kw) || (x.name || '').toLowerCase().includes(kw));
            if (!c || !c.points || !String(c.points).includes('/')) return fallback;
            const [num, den] = String(c.points).split('/').map(Number);
            return (den > 0) ? (num / den) : fallback;
        };
        const savedEval = sub.teacher_eval || {};
        const defNotes = savedEval.notes || {};
        const defScores = savedEval.rubric || {
            sch: Math.round(pickPts('schematic', 0.8) * 2.0 * 10) / 10,
            fp: Math.round(pickPts('bom', 0.8) * 2.5 * 10) / 10,
            route: Math.round(pickPts('2152', 0.8) * 2.5 * 10) / 10,
            clear: Math.round(pickPts('kích thước', 0.8) * 1.5 * 10) / 10,
            docs: Math.round(pickPts('project', 0.8) * 1.5 * 10) / 10
        };

        document.getElementById('detailModalBody').innerHTML = `
            <div class="studio-body-grid">
                <!-- LEFT: ONLINE FILE VIEWER -->
                <div class="studio-viewer-pane">
                    <div class="studio-subtabs">
                        <button type="button" class="studio-subtab active" data-st="images">🖼️ Ảnh Schematic &amp; Layout</button>
                        <button type="button" class="studio-subtab" data-st="gerber">⚙️ Gerber Viewer Online</button>
                        <button type="button" class="studio-subtab" data-st="bom">📊 Excel BoM Viewer</button>
                        <button type="button" class="studio-subtab" data-st="project">📦 Project &amp; File Gốc</button>
                    </div>

                    <div class="studio-viewer-content">
                        <!-- TAB 1: IMAGES -->
                        <div id="st-pane-images" class="st-pane">
                            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:0.65rem;">
                                <strong style="font-size:0.86rem; color:var(--text-main);">Ảnh thiết kế sinh viên nộp &amp; So sánh đề thi</strong>
                                <label style="font-size:0.8rem; cursor:pointer; display:flex; align-items:center; gap:5px; font-weight:600; color:var(--accent-blue);">
                                    <input type="checkbox" id="chkCompareWithExam" checked> Hiện đề gốc &amp; mẫu thực tế để đối chiếu
                                </label>
                            </div>
                            <div id="studioImagesContainer" class="img-compare-grid">
                                <div style="color:var(--text-subtle); font-size:0.84rem;">⏳ Đang tải ảnh...</div>
                            </div>
                            <div id="studioRefCompareBox" class="img-compare-grid" style="margin-top:0.75rem;">
                                <div class="viewer-img-card">
                                    <div style="font-size:0.78rem; font-weight:700; color:var(--accent-blue); margin-bottom:4px;">📐 Đề gốc: Sơ đồ nguyên lý (${escapeHtml(examMeta.title)})</div>
                                    <img src="${escapeHtml(examMeta.schematicImg)}" style="background:#fff;" onclick="document.getElementById('zoomedImgTag').src=this.src; document.getElementById('imageZoomModal').style.display='flex';">
                                </div>
                                ${examMeta.refImg ? `
                                <div class="viewer-img-card">
                                    <div style="font-size:0.78rem; font-weight:700; color:var(--accent-cyan); margin-bottom:4px;">🧩 Mẫu mạch thực tế tham khảo</div>
                                    <img src="${escapeHtml(examMeta.refImg)}" style="background:#fff;" onclick="document.getElementById('zoomedImgTag').src=this.src; document.getElementById('imageZoomModal').style.display='flex';">
                                </div>` : ''}
                            </div>
                        </div>

                        <!-- TAB 2: GERBER VIEWER -->
                        <div id="st-pane-gerber" class="st-pane" style="display:none;">
                            <div class="gerber-toolbar">
                                <button type="button" id="gbBtnFit">⛶ Fit Bo</button>
                                <button type="button" id="gbBtnZoomIn">🔍+</button>
                                <button type="button" id="gbBtnZoomOut">🔍-</button>
                                <button type="button" id="gbBtnFlip">🔄 Lật Bottom</button>
                                <button type="button" id="gbBtnMeasure">📏 Đo khoảng cách</button>
                                <span style="margin-left:auto; font-family:'Fira Code', monospace; font-size:0.74rem;" id="gbCoordReadout">X: 0.00 mm, Y: 0.00 mm</span>
                            </div>
                            <div id="gbMeasureBanner" style="display:none; background:#eff6ff; border:1px solid #93c5fd; color:#1e3a8a; border-radius:6px; padding:5px 10px; font-size:0.78rem; margin-bottom:6px; font-weight:700;"></div>
                            <div id="gbStatusBanner" style="font-size:0.82rem; color:var(--text-muted); margin-bottom:6px;">Nhấn để nạp file Gerber...</div>
                            <div class="gerber-workspace-split">
                                <canvas id="studioGerberCanvas" width="1200" height="680" style="width:100%; height:auto; max-height:calc(100vh - 235px); border-radius:8px; border:1px solid #334155; cursor:grab; background:#090d16;"></canvas>
                                <div class="gerber-layer-panel">
                                    <div style="font-weight:700; color:#38bdf8; margin-bottom:6px;">Lớp Gerber &amp; Khoan</div>
                                    <div style="display:flex; flex-wrap:wrap; gap:4px; margin-bottom:8px;">
                                        <button type="button" id="gbPresetAll" style="font-size:0.7rem; padding:2px 6px; border-radius:4px; border:1px solid #475569; background:#1e293b; color:#fff; cursor:pointer;">Tất cả</button>
                                        <button type="button" id="gbPresetTop" style="font-size:0.7rem; padding:2px 6px; border-radius:4px; border:1px solid #475569; background:#1e293b; color:#fff; cursor:pointer;">Mặt Top</button>
                                        <button type="button" id="gbPresetBot" style="font-size:0.7rem; padding:2px 6px; border-radius:4px; border:1px solid #475569; background:#1e293b; color:#fff; cursor:pointer;">Mặt Bottom</button>
                                    </div>
                                    <div id="gbLayerCheckboxes"></div>
                                </div>
                            </div>
                        </div>

                        <!-- TAB 3: EXCEL BOM VIEWER -->
                        <div id="st-pane-bom" class="st-pane" style="display:none;">
                            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:0.6rem;">
                                <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;" id="bomSheetTabs"></div>
                                <div style="display:flex; gap:6px; align-items:center;">
                                    <input type="text" id="bomSearchFilter" class="form-control" style="padding:4px 8px; font-size:0.8rem; width:190px;" placeholder="🔍 Lọc linh kiện / footprint...">
                                    <button type="button" id="btnDownloadBomFile" class="btn-secondary" style="padding:4px 10px; font-size:0.78rem;">📥 Tải BoM</button>
                                </div>
                            </div>
                            <div id="bomFootprintMatchBar" style="margin-bottom:0.6rem; font-size:0.78rem;"></div>
                            <div id="bomTableContainer" style="max-height:calc(100vh - 250px); overflow:auto; border:1px solid var(--border-color); border-radius:8px; background:#fff;">
                                <div style="padding:1rem; color:var(--text-subtle); font-size:0.84rem;">⏳ Đang đọc bảng Excel BoM...</div>
                            </div>
                        </div>

                        <!-- TAB 4: PROJECT & DOWNLOADS -->
                        <div id="st-pane-project" class="st-pane" style="display:none;">
                            <div id="studioProjectFilesContainer" style="font-size:0.84rem;"></div>
                        </div>
                    </div>
                </div>

                <!-- RIGHT: TEACHER GRADING RUBRIC PANEL -->
                <div class="studio-grading-pane">
                    <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid var(--border-color); padding-bottom:0.5rem;">
                        <div>
                            <div style="font-size:0.74rem; font-weight:700; color:var(--text-subtle); text-transform:uppercase;">Bảng Chấm Điểm Giảng Viên</div>
                            <div style="font-size:1.55rem; font-weight:800; color:var(--accent-blue);" id="rubricTotalDisplay">0.00 / 10</div>
                        </div>
                        <select id="rubricStatusSelect" class="form-control" style="width:130px; padding:5px 8px; font-size:0.82rem; font-weight:700;">
                            <option value="Đã chấm" ${(savedEval.status || '') === 'Đã chấm' ? 'selected' : ''}>✅ Đã chấm</option>
                            <option value="Cần sửa" ${(savedEval.status || '') === 'Cần sửa' ? 'selected' : ''}>⚠️ Cần sửa</option>
                            <option value="Chờ chấm" ${!savedEval.status ? 'selected' : ''}>⏳ Chờ chấm</option>
                        </select>
                    </div>

                    <div class="rubric-item-row">
                        <label><span>1. Sơ đồ nguyên lý (Schematic) <small style="color:var(--text-subtle);">/2.0</small></span>
                        <input type="number" class="rubric-score-input" id="rScoreSch" min="0" max="2" step="0.25" value="${defScores.sch}"></label>
                        <input type="text" id="rNoteSch" class="form-control" style="margin-top:4px; padding:4px 8px; font-size:0.76rem;" placeholder="Nhận xét mục 1 (vd: Đủ linh kiện, net rõ...)" value="${escapeHtml(defNotes.sch || '')}">
                    </div>
                    <div class="rubric-item-row">
                        <label><span>2. Bố trí &amp; Đúng Footprint (IPC-7351) <small style="color:var(--text-subtle);">/2.5</small></span>
                        <input type="number" class="rubric-score-input" id="rScoreFp" min="0" max="2.5" step="0.25" value="${defScores.fp}"></label>
                        <input type="text" id="rNoteFp" class="form-control" style="margin-top:4px; padding:4px 8px; font-size:0.76rem;" placeholder="Nhận xét mục 2 (vd: Đúng SMD 0805, TO-252...)" value="${escapeHtml(defNotes.fp || '')}">
                    </div>
                    <div class="rubric-item-row">
                        <label><span>3. Đi dây, Độ rộng &amp; Phủ đồng (IPC-2152) <small style="color:var(--text-subtle);">/2.5</small></span>
                        <input type="number" class="rubric-score-input" id="rScoreRoute" min="0" max="2.5" step="0.25" value="${defScores.route}"></label>
                        <input type="text" id="rNoteRoute" class="form-control" style="margin-top:4px; padding:4px 8px; font-size:0.76rem;" placeholder="Nhận xét mục 3 (vd: Dây nguồn to, góc 45°...)" value="${escapeHtml(defNotes.route || '')}">
                    </div>
                    <div class="rubric-item-row">
                        <label><span>4. Clearance, Silkscreen &amp; Size (IPC-2221) <small style="color:var(--text-subtle);">/1.5</small></span>
                        <input type="number" class="rubric-score-input" id="rScoreClear" min="0" max="1.5" step="0.25" value="${defScores.clear}"></label>
                        <input type="text" id="rNoteClear" class="form-control" style="margin-top:4px; padding:4px 8px; font-size:0.76rem;" placeholder="Nhận xét mục 4 (vd: Đúng 60×40mm, chữ rõ...)" value="${escapeHtml(defNotes.clear || '')}">
                    </div>
                    <div class="rubric-item-row">
                        <label><span>5. Hồ sơ BoM, Gerber &amp; Project <small style="color:var(--text-subtle);">/1.5</small></span>
                        <input type="number" class="rubric-score-input" id="rScoreDocs" min="0" max="1.5" step="0.25" value="${defScores.docs}"></label>
                        <input type="text" id="rNoteDocs" class="form-control" style="margin-top:4px; padding:4px 8px; font-size:0.76rem;" placeholder="Nhận xét mục 5 (vd: Đủ Gerber, BoM chuẩn...)" value="${escapeHtml(defNotes.docs || '')}">
                    </div>

                    <div>
                        <label for="teacherRemarkInput" style="font-size:0.8rem; font-weight:700; color:var(--text-muted); display:block; margin-bottom:4px;">Nhận xét tổng hợp của Giảng viên:</label>
                        <textarea id="teacherRemarkInput" class="form-control" rows="2" style="font-size:0.82rem;" placeholder="Nhập nhận xét chung cho bài làm của sinh viên...">${escapeHtml(savedEval.remark || '')}</textarea>
                    </div>

                    <div style="display:flex; gap:6px;">
                        <button type="button" id="btnSaveTeacherGrade" class="btn-primary" style="flex:1; background:#059669;">💾 Lưu Điểm Chính Thức</button>
                        ${state.hasFlaskBackend ? `<button type="button" id="btnRegradeSubmission" class="btn-secondary" title="Phân tích lại tự động">🔄</button>` : ''}
                    </div>
                    <button type="button" id="btnExportStudioExcel" class="btn-primary" style="width:100%; background:linear-gradient(135deg, #d97706, #b45309); font-size:0.82rem;">
                        📊 Xuất File Excel Tổng Hợp Kết Quả (.xlsx)
                    </button>

                    ${sub.notes ? `<div style="font-size:0.78rem; background:#f8fafc; padding:6px 8px; border-radius:6px; border:1px solid var(--border-color);"><strong>Ghi chú SV:</strong> ${escapeHtml(sub.notes)}</div>` : ''}

                    <details open style="font-size:0.78rem; border-top:1px solid var(--border-color); padding-top:0.5rem;">
                        <summary style="cursor:pointer; font-weight:700; color:var(--accent-blue);">📋 Kết quả phân tích kỹ thuật tự động (${g.score_10 ?? 0}/10)</summary>
                        <div style="display:flex; flex-direction:column; gap:5px; margin-top:6px;">
                            ${checks.map(c => `
                                <div class="grade-check-item ${c.pass ? 'ok' : 'warn'}" style="padding:5px 8px; font-size:0.75rem;">
                                    <strong>${c.pass ? '✅' : '⚠️'} ${escapeHtml(c.standard)} (${escapeHtml(c.points)})</strong>: ${escapeHtml(c.msg)}
                                </div>
                            `).join('')}
                        </div>
                    </details>
                </div>
            </div>
        `;

        // --- Bind Rubric Live Sum & Save ---
        const rubricInputs = ['rScoreSch', 'rScoreFp', 'rScoreRoute', 'rScoreClear', 'rScoreDocs'].map(id => document.getElementById(id));
        const updateRubricTotal = () => {
            const total = rubricInputs.reduce((acc, el) => acc + (parseFloat(el.value) || 0), 0);
            document.getElementById('rubricTotalDisplay').textContent = `${Math.min(10, Math.max(0, total)).toFixed(2)} / 10`;
            return Math.round(Math.min(10, Math.max(0, total)) * 100) / 100;
        };
        rubricInputs.forEach(el => el?.addEventListener('input', updateRubricTotal));
        updateRubricTotal();

        document.getElementById('btnSaveTeacherGrade')?.addEventListener('click', async () => {
            const total = updateRubricTotal();
            const statusSelect = document.getElementById('rubricStatusSelect');
            if (statusSelect.value === 'Chờ chấm') statusSelect.value = 'Đã chấm';
            const teacherEval = {
                rubric: {
                    sch: parseFloat(document.getElementById('rScoreSch').value) || 0,
                    fp: parseFloat(document.getElementById('rScoreFp').value) || 0,
                    route: parseFloat(document.getElementById('rScoreRoute').value) || 0,
                    clear: parseFloat(document.getElementById('rScoreClear').value) || 0,
                    docs: parseFloat(document.getElementById('rScoreDocs').value) || 0
                },
                notes: {
                    sch: (document.getElementById('rNoteSch').value || '').trim(),
                    fp: (document.getElementById('rNoteFp').value || '').trim(),
                    route: (document.getElementById('rNoteRoute').value || '').trim(),
                    clear: (document.getElementById('rNoteClear').value || '').trim(),
                    docs: (document.getElementById('rNoteDocs').value || '').trim()
                },
                total_score: total,
                status: statusSelect.value,
                remark: document.getElementById('teacherRemarkInput').value.trim(),
                graded_at: new Date().toISOString()
            };
            sub.teacher_eval = teacherEval;
            state.localSubmissions[sub.submission_id] = sub;
            localStorage.setItem('pcb_local_submissions', JSON.stringify(state.localSubmissions));

            const btn = document.getElementById('btnSaveTeacherGrade');
            btn.disabled = true;
            btn.textContent = 'Đang lưu...';
            try {
                if (state.hasFlaskBackend) {
                    await fetch(`/api/teacher/save-grade/${encodeURIComponent(sub.submission_id)}`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ teacher_eval: teacherEval })
                    });
                }
                await syncSubmissionToFirebase(sub);
                renderTeacherTable();
                btn.textContent = '✅ Đã lưu điểm!';
                setTimeout(() => { btn.textContent = '💾 Lưu Điểm Chính Thức'; }, 1500);
            } finally {
                btn.disabled = false;
            }
        });

        document.getElementById('btnExportStudioExcel')?.addEventListener('click', () => {
            // Đồng bộ nhanh giá trị đang nhập trên form của SV hiện tại vào bản xuất Excel
            const liveTotal = updateRubricTotal();
            sub.teacher_eval = {
                rubric: {
                    sch: parseFloat(document.getElementById('rScoreSch').value) || 0,
                    fp: parseFloat(document.getElementById('rScoreFp').value) || 0,
                    route: parseFloat(document.getElementById('rScoreRoute').value) || 0,
                    clear: parseFloat(document.getElementById('rScoreClear').value) || 0,
                    docs: parseFloat(document.getElementById('rScoreDocs').value) || 0
                },
                notes: {
                    sch: (document.getElementById('rNoteSch').value || '').trim(),
                    fp: (document.getElementById('rNoteFp').value || '').trim(),
                    route: (document.getElementById('rNoteRoute').value || '').trim(),
                    clear: (document.getElementById('rNoteClear').value || '').trim(),
                    docs: (document.getElementById('rNoteDocs').value || '').trim()
                },
                total_score: liveTotal,
                status: document.getElementById('rubricStatusSelect').value,
                remark: document.getElementById('teacherRemarkInput').value.trim()
            };
            const currentList = state.cachedSubmissions.length ? state.cachedSubmissions : [sub];
            exportTeacherResultsExcel(currentList);
        });

        document.getElementById('btnRegradeSubmission')?.addEventListener('click', async () => {
            const { geminiKey } = getSysConfig();
            const btn = document.getElementById('btnRegradeSubmission');
            btn.disabled = true;
            try {
                const r = await fetch(`/api/regrade/${encodeURIComponent(sub.submission_id)}`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ gemini_api_key: geminiKey })
                });
                const d = await r.json();
                if (d.status === 'ok') {
                    d.record.teacher_eval = sub.teacher_eval || null;
                    await syncSubmissionToFirebase(d.record);
                    await loadTeacherSubmissions();
                    openDetailModal(d.record);
                }
            } finally {
                btn.disabled = false;
            }
        });

        // --- Sub-tabs switching with lazy loaders ---
        let gerberLoaded = false, bomLoaded = false, projLoaded = false;
        const loadImagesTab = async () => {
            const container = document.getElementById('studioImagesContainer');
            const items = [
                ...(sub.files?.schematic || []).map(f => ({ ...f, title: '📐 Sơ đồ nguyên lý (SV)' })),
                ...(sub.files?.layout || []).map(f => ({ ...f, title: '🖥️ Sơ đồ PCB Layout (SV)' }))
            ];
            if (!items.length) {
                container.innerHTML = '<div style="color:var(--text-subtle); font-size:0.84rem;">Sinh viên chưa nộp file ảnh Schematic / Layout.</div>';
                return;
            }
            const cardsHtml = [];
            for (const item of items) {
                let imgSrc = '';
                const fetched = await fetchSubmissionFileBytes(item);
                if (fetched) {
                    const blob = new Blob([fetched.buffer], { type: fetched.mimeType || 'image/png' });
                    imgSrc = URL.createObjectURL(blob);
                } else if (item.fileId) {
                    imgSrc = `https://drive.google.com/thumbnail?id=${encodeURIComponent(item.fileId)}&sz=w1600`;
                }
                cardsHtml.push(`
                    <div class="viewer-img-card">
                        <div style="display:flex; justify-content:space-between; font-size:0.78rem; font-weight:700; margin-bottom:4px;">
                            <span>${escapeHtml(item.title)}: ${escapeHtml(item.orig_name || '')}</span>
                            ${item.fileUrl ? `<a href="${escapeHtml(item.fileUrl)}" target="_blank" style="color:var(--accent-blue);">Drive ↗</a>` : ''}
                        </div>
                        ${imgSrc
                            ? `<img src="${imgSrc}" onclick="document.getElementById('zoomedImgTag').src=this.src; document.getElementById('imageZoomModal').style.display='flex';">`
                            : `<div style="padding:1rem; background:#f1f5f9; border-radius:6px; font-size:0.8rem;">Không tải được ảnh trực tiếp. Hãy mở Google Drive để xem.</div>`
                        }
                    </div>
                `);
            }
            container.innerHTML = cardsHtml.join('');
        };

        const loadGerberTab = async () => {
            if (gerberLoaded) return;
            gerberLoaded = true;
            const statusEl = document.getElementById('gbStatusBanner');
            const canvas = document.getElementById('studioGerberCanvas');
            const layerBox = document.getElementById('gbLayerCheckboxes');
            const gFiles = sub.files?.gerber || [];
            if (!gFiles.length) {
                statusEl.textContent = 'Sinh viên chưa nộp file Gerber.';
                return;
            }
            statusEl.textContent = '⏳ Đang tải và giải mã các lớp Gerber RS-274X & NC Drill...';
            const viewer = new GerberCanvasViewer(canvas, {
                onCoords: (pt) => {
                    document.getElementById('gbCoordReadout').textContent = `X: ${pt.x.toFixed(2)} mm, Y: ${pt.y.toFixed(2)} mm`;
                },
                onMeasure: (m) => {
                    const mb = document.getElementById('gbMeasureBanner');
                    if (!m) { mb.textContent = '📏 Nhấn điểm thứ 2 trên mạch để đo khoảng cách...'; return; }
                    mb.textContent = `📏 Khoảng cách đo: ${m.d.toFixed(2)} mm (${(m.d / 0.0254).toFixed(1)} mil) | ΔX = ${m.dx.toFixed(2)} mm, ΔY = ${m.dy.toFixed(2)} mm`;
                }
            });

            let layers = [];
            const rawEntries = [];
            for (const gf of gFiles) {
                const fetched = await fetchSubmissionFileBytes(gf);
                if (!fetched) continue;
                const name = (fetched.fileName || gf.orig_name || '').toLowerCase();
                if (name.endsWith('.zip')) {
                    const zl = await viewer.loadFromZipBlob(fetched.buffer);
                    layers.push(...zl);
                } else {
                    const txt = new TextDecoder('latin-1').decode(fetched.buffer);
                    rawEntries.push({ name: gf.orig_name || fetched.fileName, text: txt });
                }
            }
            if (rawEntries.length) {
                layers = await viewer.loadFromFiles(rawEntries);
            }

            if (!layers.length) {
                statusEl.innerHTML = '<span style="color:#dc2626;">⚠️ Chưa đọc được lớp Gerber online (hãy cập nhật Code.gs phiên bản mới nhất có <code>action=getFile</code> và Deploy New Version, hoặc mở file trực tiếp trên Google Drive).</span>';
                return;
            }

            const w = (viewer.bounds.maxX - viewer.bounds.minX).toFixed(2);
            const h = (viewer.bounds.maxY - viewer.bounds.minY).toFixed(2);
            statusEl.innerHTML = `<span style="color:#059669; font-weight:700;">✓ Đã nạp ${layers.length} lớp Gerber/Drill | Kích thước đo được: ${w} × ${h} mm</span>`;

            const renderLayerToggles = () => {
                layerBox.innerHTML = viewer.layers.map((ly, i) => `
                    <label class="gerber-layer-item">
                        <input type="checkbox" data-ly-idx="${i}" ${ly.visible ? 'checked' : ''}>
                        <span class="gerber-color-dot" style="background:${ly.color};"></span>
                        <span style="flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${escapeHtml(ly.filename)}">${escapeHtml(ly.label)}</span>
                        <span style="color:#94a3b8; font-size:0.7rem;">${ly.primitives.length}</span>
                    </label>
                `).join('');
                layerBox.querySelectorAll('input[type="checkbox"]').forEach(cb => {
                    cb.addEventListener('change', () => {
                        viewer.layers[Number(cb.dataset.lyIdx)].visible = cb.checked;
                        viewer.render();
                    });
                });
            };
            renderLayerToggles();

            document.getElementById('gbBtnFit').onclick = () => viewer.fitBoard();
            document.getElementById('gbBtnZoomIn').onclick = () => { viewer.scale *= 1.25; viewer.render(); };
            document.getElementById('gbBtnZoomOut').onclick = () => { viewer.scale *= 0.8; viewer.render(); };
            document.getElementById('gbBtnFlip').onclick = (e) => {
                viewer.flipX = !viewer.flipX;
                e.target.classList.toggle('active', viewer.flipX);
                viewer.fitBoard();
            };
            document.getElementById('gbBtnMeasure').onclick = (e) => {
                viewer.measureMode = !viewer.measureMode;
                viewer.measurePts = [];
                e.target.classList.toggle('active', viewer.measureMode);
                const mb = document.getElementById('gbMeasureBanner');
                mb.style.display = viewer.measureMode ? 'block' : 'none';
                mb.textContent = '📏 Chế độ đo: Nhấn 2 điểm bất kỳ trên mạch để đo khoảng cách (mm / mil).';
                canvas.style.cursor = viewer.measureMode ? 'crosshair' : 'grab';
                viewer.render();
            };
            document.getElementById('gbPresetAll').onclick = () => { viewer.layers.forEach(l => l.visible = true); renderLayerToggles(); viewer.render(); };
            document.getElementById('gbPresetTop').onclick = () => {
                viewer.layers.forEach(l => l.visible = l.key.startsWith('top') || l.key === 'outline' || l.key === 'drill');
                renderLayerToggles(); viewer.render();
            };
            document.getElementById('gbPresetBot').onclick = () => {
                viewer.layers.forEach(l => l.visible = l.key.startsWith('bot') || l.key === 'outline' || l.key === 'drill');
                renderLayerToggles(); viewer.render();
            };
        };

        const loadBomTab = async () => {
            if (bomLoaded) return;
            bomLoaded = true;
            const bomItem = (sub.files?.bom || [])[0];
            const tableBox = document.getElementById('bomTableContainer');
            const sheetTabsBox = document.getElementById('bomSheetTabs');
            const matchBar = document.getElementById('bomFootprintMatchBar');
            const bomMeta = g.metrics?.bom || {};

            const matched = bomMeta.matched_parts || [];
            const missing = bomMeta.missing_parts || [];
            matchBar.innerHTML = `
                <span class="badge badge-easy">✓ Khớp (${matched.length}): ${escapeHtml(matched.join(', ') || 'Không')}</span>
                ${missing.length ? `<span class="badge badge-hard" style="margin-left:6px;">⚠ Chưa thấy (${missing.length}): ${escapeHtml(missing.join(', '))}</span>` : ''}
            `;

            let sheetsMap = null;
            let rawFetched = null;
            if (bomItem) {
                rawFetched = await fetchSubmissionFileBytes(bomItem);
                if (rawFetched && window.XLSX) {
                    try {
                        const wb = window.XLSX.read(rawFetched.buffer, { type: 'array' });
                        sheetsMap = {};
                        wb.SheetNames.forEach(sn => {
                            const rows = window.XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, defval: '' })
                                .filter(r => r.some(c => String(c).trim() !== ''));
                            if (rows.length) sheetsMap[sn] = rows;
                        });
                    } catch (_) {}
                }
            }

            if (!sheetsMap && (bomMeta.preview_rows || []).length) {
                sheetsMap = { 'BoM': bomMeta.preview_rows };
            }

            if (!sheetsMap || !Object.keys(sheetsMap).length) {
                tableBox.innerHTML = '<div style="padding:1rem; color:var(--text-subtle);">Không có dữ liệu bảng BoM Excel để hiển thị.</div>';
                return;
            }

            const sheetNames = Object.keys(sheetsMap);
            let activeSheet = sheetNames[0];
            const renderSheet = () => {
                const rows = sheetsMap[activeSheet] || [];
                const q = (document.getElementById('bomSearchFilter')?.value || '').trim().toLowerCase();
                const header = rows[0] || [];
                const body = rows.slice(1).filter(r => !q || r.some(c => String(c).toLowerCase().includes(q)));
                tableBox.innerHTML = `
                    <table class="data-table" style="font-size:0.78rem;">
                        <thead><tr><th>#</th>${header.map(h => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead>
                        <tbody>${body.map((r, i) => `<tr><td>${i + 1}</td>${r.map(c => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`).join('')}</tbody>
                    </table>
                `;
            };

            sheetTabsBox.innerHTML = sheetNames.map(sn => `
                <button type="button" class="btn-secondary bom-sheet-btn" data-sheet="${escapeHtml(sn)}" style="padding:3px 9px; font-size:0.76rem; ${sn === activeSheet ? 'border-color:#2563eb; background:#eff6ff; color:#1d4ed8;' : ''}">${escapeHtml(sn)}</button>
            `).join('');
            sheetTabsBox.querySelectorAll('.bom-sheet-btn').forEach(b => {
                b.addEventListener('click', () => {
                    activeSheet = b.dataset.sheet;
                    sheetTabsBox.querySelectorAll('.bom-sheet-btn').forEach(x => x.style.cssText = 'padding:3px 9px; font-size:0.76rem;');
                    b.style.cssText = 'padding:3px 9px; font-size:0.76rem; border-color:#2563eb; background:#eff6ff; color:#1d4ed8;';
                    renderSheet();
                });
            });
            document.getElementById('bomSearchFilter').oninput = renderSheet;
            document.getElementById('btnDownloadBomFile').onclick = () => {
                if (rawFetched) {
                    const blob = new Blob([rawFetched.buffer], { type: rawFetched.mimeType });
                    const a = document.createElement('a');
                    a.href = URL.createObjectURL(blob);
                    a.download = rawFetched.fileName || bomItem.orig_name || 'BoM.xlsx';
                    a.click();
                } else if (bomItem?.fileUrl) {
                    window.open(bomItem.fileUrl, '_blank');
                }
            };
            renderSheet();
        };

        const loadProjectTab = async () => {
            if (projLoaded) return;
            projLoaded = true;
            const box = document.getElementById('studioProjectFilesContainer');
            const projMeta = g.metrics?.project || {};
            const slots = sub.files || {};
            const labels = {
                schematic: '1. Ảnh Sơ đồ nguyên lý',
                layout: '2. Ảnh PCB Layout',
                bom: '3. File Excel BoM',
                gerber: '4. File Gerber & NC Drill',
                project: '5. File Project Altium gốc'
            };
            const listHtml = Object.keys(labels).map(k => {
                const arr = slots[k] || [];
                return `
                    <div style="background:#fff; border:1px solid var(--border-color); border-radius:8px; padding:0.65rem 0.85rem; margin-bottom:0.55rem;">
                        <strong>${labels[k]}</strong>
                        ${arr.length ? arr.map(f => `
                            <div style="display:flex; justify-content:space-between; align-items:center; margin-top:4px; font-size:0.8rem; color:var(--text-muted);">
                                <span>📄 ${escapeHtml(f.orig_name || f.saved_name)} (${f.size_kb || '?'} KB)</span>
                                <div style="display:flex; gap:8px;">
                                    ${f.fileUrl ? `<a href="${escapeHtml(f.fileUrl)}" target="_blank" style="color:var(--accent-blue); font-weight:600;">Mở Drive ↗</a>` : ''}
                                    ${(f.rel_path || f.fileId) ? `<button type="button" class="btn-secondary btn-dl-slot-file" data-slot="${k}" data-name="${escapeHtml(f.orig_name)}" style="padding:2px 8px; font-size:0.74rem;">📥 Tải về</button>` : ''}
                                </div>
                            </div>
                        `).join('') : '<div style="color:var(--text-subtle); font-size:0.78rem; margin-top:3px;">Chưa nộp</div>'}
                    </div>
                `;
            }).join('');

            box.innerHTML = `
                <div style="background:#fff; border:1px solid var(--border-color); border-radius:8px; padding:0.7rem 0.85rem; margin-bottom:0.7rem;">
                    <strong>Cấu trúc Project Altium phát hiện (${(projMeta.files_found || []).length} file):</strong>
                    <div style="margin-top:4px; display:flex; gap:6px; flex-wrap:wrap;">
                        <span class="badge ${projMeta.has_prjpcb ? 'badge-easy' : 'badge-hard'}">.PrjPcb ${projMeta.has_prjpcb ? '✓' : '✕'}</span>
                        <span class="badge ${projMeta.has_schdoc ? 'badge-easy' : 'badge-hard'}">.SchDoc ${projMeta.has_schdoc ? '✓' : '✕'}</span>
                        <span class="badge ${projMeta.has_pcbdoc ? 'badge-easy' : 'badge-hard'}">.PcbDoc ${projMeta.has_pcbdoc ? '✓' : '✕'}</span>
                        <span class="badge ${projMeta.naming_ok ? 'badge-easy' : 'badge-medium'}">Tên SV ${projMeta.naming_ok ? '✓' : 'Chưa rõ'}</span>
                    </div>
                    ${(projMeta.files_found || []).length ? `<div style="margin-top:6px; font-family:'Fira Code', monospace; font-size:0.74rem; color:var(--text-muted);">${projMeta.files_found.map(escapeHtml).join(' • ')}</div>` : ''}
                </div>
                ${listHtml}
            `;

            box.querySelectorAll('.btn-dl-slot-file').forEach(btn => {
                btn.addEventListener('click', async () => {
                    const item = (slots[btn.dataset.slot] || []).find(x => x.orig_name === btn.dataset.name);
                    if (!item) return;
                    const fetched = await fetchSubmissionFileBytes(item);
                    if (fetched) {
                        const blob = new Blob([fetched.buffer], { type: fetched.mimeType });
                        const a = document.createElement('a');
                        a.href = URL.createObjectURL(blob);
                        a.download = fetched.fileName || item.orig_name;
                        a.click();
                    } else if (item.fileUrl) {
                        window.open(item.fileUrl, '_blank');
                    }
                });
            });
        };

        document.querySelectorAll('.studio-subtab').forEach(tabBtn => {
            tabBtn.addEventListener('click', () => {
                const target = tabBtn.dataset.st;
                document.querySelectorAll('.studio-subtab').forEach(b => b.classList.toggle('active', b === tabBtn));
                document.querySelectorAll('.st-pane').forEach(p => { p.style.display = (p.id === `st-pane-${target}`) ? 'block' : 'none'; });
                if (target === 'gerber') loadGerberTab();
                if (target === 'bom') loadBomTab();
                if (target === 'project') loadProjectTab();
            });
        });

        document.getElementById('chkCompareWithExam')?.addEventListener('change', (e) => {
            document.getElementById('studioRefCompareBox').style.display = e.target.checked ? 'grid' : 'none';
        });

        loadImagesTab();
        modal.style.display = 'flex';
    }

    function initAutoRefresh() {
        const selectAuto = document.getElementById('selectAutoRefresh');
        const countdownSpan = document.getElementById('autoRefreshCountdown');

        function startLoop() {
            if (state.autoRefreshTimer) clearInterval(state.autoRefreshTimer);
            if (!selectAuto) return;
            const sec = parseInt(selectAuto.value, 10);
            if (!sec || sec <= 0) {
                if (countdownSpan) countdownSpan.textContent = '';
                return;
            }
            state.autoRefreshCountdownSec = sec;
            if (countdownSpan) countdownSpan.textContent = `${state.autoRefreshCountdownSec}s`;

            state.autoRefreshTimer = setInterval(() => {
                state.autoRefreshCountdownSec--;
                if (state.autoRefreshCountdownSec <= 0) {
                    state.autoRefreshCountdownSec = sec;
                    const teacherTab = document.getElementById('teacher');
                    if (teacherTab && teacherTab.classList.contains('active')) {
                        loadTeacherSubmissions();
                    }
                }
                if (countdownSpan) countdownSpan.textContent = `${state.autoRefreshCountdownSec}s`;
            }, 1000);
        }

        selectAuto?.addEventListener('change', startLoop);
        startLoop();
    }

    function initTeacherTesterModal() {
        const modal = document.getElementById('teacherTesterModal');
        document.getElementById('btnOpenTeacherTester')?.addEventListener('click', () => {
            modal.style.display = 'flex';
        });
        document.getElementById('btnCloseTeacherTester')?.addEventListener('click', () => {
            modal.style.display = 'none';
        });
        document.getElementById('btnRunTeacherGrade')?.addEventListener('click', async () => {
            const name = document.getElementById('tTestName').value.trim() || 'Sinh viên kiểm tra';
            const id = document.getElementById('tTestId').value.trim() || '000001';
            const examId = Number(document.getElementById('tTestExam').value) || 1;
            const exam = PCB_EXAMS.find(e => e.id === examId) || PCB_EXAMS[0];
            const slots = {
                schematic: Array.from(document.getElementById('tFileSch').files || []),
                layout: Array.from(document.getElementById('tFileLay').files || []),
                bom: Array.from(document.getElementById('tFileBom').files || []),
                gerber: Array.from(document.getElementById('tFileGerber').files || []),
                project: Array.from(document.getElementById('tFileProj').files || [])
            };
            const { geminiKey } = getSysConfig();
            const btn = document.getElementById('btnRunTeacherGrade');
            btn.disabled = true;
            btn.textContent = 'Đang phân tích & chấm...';
            try {
                const grade = await ipcGraderEngine.gradeClientSide(exam, name, id, slots, '', geminiKey);
                document.getElementById('teacherTesterResult').innerHTML = renderGradeBreakdownHtml(grade);
            } finally {
                btn.disabled = false;
                btn.textContent = '📊 Chấm Điểm Theo Chuẩn IPC';
            }
        });
    }

    function formatCriterionCell(score, maxScore, note, fallbackCheckMsg) {
        const sStr = (score !== undefined && score !== '') ? `${score}/${maxScore}đ` : 'Chưa chấm';
        const detail = note || fallbackCheckMsg || '';
        return detail ? `${sStr} — ${detail}` : sStr;
    }

    function exportTeacherResultsExcel(list) {
        const rowsSource = Array.isArray(list) ? list : [];
        if (!rowsSource.length) {
            alert('Chưa có dữ liệu bài nộp để xuất Excel!');
            return;
        }

        const todayStr = new Date().toLocaleDateString('vi-VN');
        const dateSlug = new Date().toISOString().slice(0, 10);

        const summaryHeader = [
            'STT',
            'MSSV',
            'Họ và Tên',
            'Đề thi',
            '1. Sơ đồ nguyên lý (/2.0) & Nhận xét',
            '2. Bố trí & Footprint (/2.5) & Nhận xét',
            '3. Đi dây & Phủ đồng (/2.5) & Nhận xét',
            '4. Clearance, Silkscreen & Size (/1.5) & Nhận xét',
            '5. Hồ sơ BoM, Gerber & Project (/1.5) & Nhận xét',
            'Nhận xét chung của Giảng viên',
            'Điểm cuối cùng (/10)',
            'Trạng thái',
            'Link Google Drive'
        ];

        const summaryRows = rowsSource.map((s, i) => {
            const g = s.grade || {};
            const te = s.teacher_eval || {};
            const rb = te.rubric || {};
            const nt = te.notes || {};
            const checks = g.checks || [];
            const findAutoMsg = (kw) => (checks.find(c => (c.standard || '').toLowerCase().includes(kw) || (c.name || '').toLowerCase().includes(kw)) || {}).msg || '';

            const finalScore = (te.total_score !== undefined && te.total_score !== '')
                ? Number(te.total_score)
                : (g.score_10 !== undefined ? Number(g.score_10) : '');

            return [
                i + 1,
                String(s.student_id || ''),
                s.student_name || '',
                `Đề ${s.exam_code || String(s.exam_id).padStart(2, '0')} - ${s.exam_title || ''}`,
                formatCriterionCell(rb.sch, 2.0, nt.sch, findAutoMsg('schematic')),
                formatCriterionCell(rb.fp, 2.5, nt.fp, findAutoMsg('bom')),
                formatCriterionCell(rb.route, 2.5, nt.route, findAutoMsg('2152')),
                formatCriterionCell(rb.clear, 1.5, nt.clear, findAutoMsg('kích thước')),
                formatCriterionCell(rb.docs, 1.5, nt.docs, findAutoMsg('project')),
                te.remark || g.summary || '',
                finalScore,
                te.status || 'Chờ chấm',
                s.drive_folder_url || COURSE_INFO.driveFolderUrl
            ];
        });

        if (window.XLSX) {
            const wb = window.XLSX.utils.book_new();

            // Sheet 1: Bảng tổng hợp nhận xét kèm điểm + điểm cuối cùng
            const sheet1Data = [
                ['TRƯỜNG ĐẠI HỌC MỎ - ĐỊA CHẤT | KHOA CƠ - ĐIỆN | BỘ MÔN KỸ THUẬT ĐIỆN - ĐIỆN TỬ'],
                ['BẢNG TỔNG HỢP KẾT QUẢ CHẤM ĐIỂM THỰC HÀNH — HỌC PHẦN: 7090324 - THIẾT KẾ MẠCH IN'],
                [`Giảng viên chấm bài: ThS. Nguyễn Tiến Sỹ | Ngày xuất: ${todayStr} | Tổng số sinh viên: ${rowsSource.length}`],
                [],
                summaryHeader,
                ...summaryRows
            ];
            const ws1 = window.XLSX.utils.aoa_to_sheet(sheet1Data);
            ws1['!merges'] = [
                { s: { r: 0, c: 0 }, e: { r: 0, c: 12 } },
                { s: { r: 1, c: 0 }, e: { r: 1, c: 12 } },
                { s: { r: 2, c: 0 }, e: { r: 2, c: 12 } }
            ];
            ws1['!cols'] = [
                { wch: 6 }, { wch: 14 }, { wch: 24 }, { wch: 30 },
                { wch: 32 }, { wch: 32 }, { wch: 32 }, { wch: 32 }, { wch: 32 },
                { wch: 36 }, { wch: 16 }, { wch: 14 }, { wch: 42 }
            ];
            window.XLSX.utils.book_append_sheet(wb, ws1, 'Tong_Hop_Cham_Diem');

            // Sheet 2: Tách cột điểm số riêng để tiện thống kê/tính toán
            const detailHeader = [
                'STT', 'MSSV', 'Họ và Tên', 'Đề thi',
                'Điểm Mục 1 (/2.0)', 'Nhận xét Mục 1',
                'Điểm Mục 2 (/2.5)', 'Nhận xét Mục 2',
                'Điểm Mục 3 (/2.5)', 'Nhận xét Mục 3',
                'Điểm Mục 4 (/1.5)', 'Nhận xét Mục 4',
                'Điểm Mục 5 (/1.5)', 'Nhận xét Mục 5',
                'Nhận xét chung', 'Điểm cuối cùng (/10)', 'Trạng thái'
            ];
            const detailRows = rowsSource.map((s, i) => {
                const g = s.grade || {};
                const te = s.teacher_eval || {};
                const rb = te.rubric || {};
                const nt = te.notes || {};
                const finalScore = (te.total_score !== undefined && te.total_score !== '')
                    ? Number(te.total_score)
                    : (g.score_10 !== undefined ? Number(g.score_10) : '');
                return [
                    i + 1, String(s.student_id || ''), s.student_name || '', `Đề ${s.exam_code || s.exam_id}`,
                    rb.sch ?? '', nt.sch || '',
                    rb.fp ?? '', nt.fp || '',
                    rb.route ?? '', nt.route || '',
                    rb.clear ?? '', nt.clear || '',
                    rb.docs ?? '', nt.docs || '',
                    te.remark || '', finalScore, te.status || 'Chờ chấm'
                ];
            });
            const ws2 = window.XLSX.utils.aoa_to_sheet([detailHeader, ...detailRows]);
            ws2['!cols'] = [
                { wch: 6 }, { wch: 14 }, { wch: 24 }, { wch: 12 },
                { wch: 14 }, { wch: 26 }, { wch: 14 }, { wch: 26 },
                { wch: 14 }, { wch: 26 }, { wch: 14 }, { wch: 26 },
                { wch: 14 }, { wch: 26 }, { wch: 34 }, { wch: 16 }, { wch: 14 }
            ];
            window.XLSX.utils.book_append_sheet(wb, ws2, 'Chi_Tiet_Diem_So');

            window.XLSX.writeFile(wb, `Tong_Hop_Cham_Diem_PCB_7090324_${dateSlug}.xlsx`);
            return;
        }

        // Fallback CSV nếu offline không tải được SheetJS
        let csv = '\uFEFF' + summaryHeader.map(h => `"${h}"`).join(',') + '\r\n';
        summaryRows.forEach(r => {
            csv += r.map((v, idx) => `"${String(idx === 1 ? `'${v}` : v).replace(/"/g, '""')}"`).join(',') + '\r\n';
        });
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `Tong_Hop_Cham_Diem_PCB_7090324_${dateSlug}.csv`;
        a.click();
    }

    function initTeacherDashboard() {
        document.getElementById('btnCloseDetailModal')?.addEventListener('click', () => {
            document.getElementById('submissionDetailModal').style.display = 'none';
        });
        document.getElementById('teacherSearchInput')?.addEventListener('input', renderTeacherTable);
        document.getElementById('teacherFilterExam')?.addEventListener('change', renderTeacherTable);
        document.getElementById('btnRefreshTeacherTable')?.addEventListener('click', loadTeacherSubmissions);
        document.getElementById('cloudStatusBadge')?.addEventListener('click', checkCloudStatusOnStartup);

        initAutoRefresh();
        initTeacherTesterModal();

        document.getElementById('btnCopyClassLink')?.addEventListener('click', async () => {
            const { gasUrl, firebaseUrl } = getSysConfig();
            const url = new URL(window.location.href.split('?')[0]);
            if (gasUrl) url.searchParams.set('gas', gasUrl);
            if (firebaseUrl) url.searchParams.set('db', firebaseUrl);
            await navigator.clipboard.writeText(url.toString());
            alert('Đã copy đường dẫn lớp học cho sinh viên:\n' + url.toString());
        });

        document.getElementById('btnExportCsv')?.addEventListener('click', () => {
            exportTeacherResultsExcel(state.cachedSubmissions);
        });

        document.getElementById('btnClearTestSubmissions')?.addEventListener('click', async () => {
            if (!confirm('Xóa toàn bộ dữ liệu bài nộp test trên máy và Cloud?')) return;
            localStorage.removeItem('pcb_local_submissions');
            localStorage.removeItem('pcb_last_record');
            state.localSubmissions = {};
            state.lastRecord = null;
            if (state.hasFlaskBackend) {
                await fetch('/api/submissions/clear', { method: 'POST' });
            }
            const { firebaseUrl } = getSysConfig();
            if (firebaseUrl) {
                try { await fetch(`${firebaseUrl}/${FIREBASE_PCB_NODE}.json`, { method: 'DELETE' }); } catch (_) {}
            }
            loadTeacherSubmissions();
        });

        const cfgModal = document.getElementById('systemConfigModal');
        document.getElementById('btnOpenSystemConfig')?.addEventListener('click', () => {
            const cfg = getSysConfig();
            document.getElementById('inputGasUrl').value = cfg.gasUrl;
            document.getElementById('inputFirebaseUrl').value = cfg.firebaseUrl;
            document.getElementById('inputGeminiApiKey').value = cfg.geminiKey;
            document.getElementById('gasTestStatus').textContent = '';
            cfgModal.style.display = 'flex';
        });
        document.getElementById('btnCloseSystemConfig')?.addEventListener('click', () => {
            cfgModal.style.display = 'none';
        });
        document.getElementById('btnCopyGasCode')?.addEventListener('click', async () => {
            await navigator.clipboard.writeText(GAS_SOURCE_TEMPLATE);
            alert('Đã copy mã Google Apps Script (Code.gs)!');
        });
        document.getElementById('btnTestGasConnection')?.addEventListener('click', async () => {
            const url = document.getElementById('inputGasUrl').value.trim();
            const statusEl = document.getElementById('gasTestStatus');
            if (!url) {
                statusEl.innerHTML = '<span style="color:#dc2626;">Vui lòng nhập URL Google Apps Script (/exec).</span>';
                return;
            }
            statusEl.innerHTML = '<span style="color:#2563eb;">Đang kiểm tra kết nối Drive...</span>';
            try {
                const r = await fetch(url);
                const d = await r.json();
                if (d.status === 'ok') {
                    statusEl.innerHTML = `<span style="color:#059669;">✓ Kết nối thành công thư mục: <strong>${escapeHtml(d.folderName)}</strong></span>`;
                } else {
                    statusEl.innerHTML = `<span style="color:#dc2626;">❌ Lỗi: ${escapeHtml(d.message)}</span>`;
                }
            } catch (err) {
                statusEl.innerHTML = `<span style="color:#dc2626;">❌ Lỗi kết nối (${escapeHtml(err.message)}). Kiểm tra quyền Anyone khi Deploy.</span>`;
            }
        });
        document.getElementById('btnSaveSystemConfig')?.addEventListener('click', async () => {
            const gasUrl = document.getElementById('inputGasUrl').value.trim();
            const firebaseUrl = document.getElementById('inputFirebaseUrl').value.trim().replace(/\/+$/, '');
            const geminiKey = document.getElementById('inputGeminiApiKey').value.trim();
            localStorage.setItem('pcb_gas_url', gasUrl);
            localStorage.setItem('pcb_firebase_url', firebaseUrl);
            localStorage.setItem('pcb_gemini_key', geminiKey);
            if (state.hasFlaskBackend) {
                await fetch('/api/config', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ gas_url: gasUrl, firebase_url: firebaseUrl, gemini_api_key: geminiKey })
                });
            }
            updateGasIndicator();
            checkCloudStatusOnStartup();
            cfgModal.style.display = 'none';
            alert('Đã lưu cấu hình Google Drive & Đồng bộ từ xa!');
        });
    }

    // ---------------------------------------------------------
    // 8. PRINTABLE STUDENT RECEIPT PDF (NO SCORES)
    // ---------------------------------------------------------
    function initPdfExport() {
        document.getElementById('btnPrintPdfReport')?.addEventListener('click', () => {
            if (!state.student || !state.student.name) {
                alert('Vui lòng đăng nhập sinh viên trước khi in phiếu xác nhận!');
                return;
            }
            const exam = getCurrentExam();
            const rec = state.lastRecord || {};
            const f = rec.files || {};
            const reportContainer = document.getElementById('pdfReportContainer');
            const rows = [
                ['1', 'Ảnh chụp màn hình Sơ đồ nguyên lý', (f.schematic || []).map(x => x.orig_name).join(', ') || 'Chưa nộp'],
                ['2', 'Ảnh chụp màn hình PCB Layout', (f.layout || []).map(x => x.orig_name).join(', ') || 'Chưa nộp'],
                ['3', 'File Excel BoM', (f.bom || []).map(x => x.orig_name).join(', ') || 'Chưa nộp'],
                ['4', 'File Gerber & NC Drill', (f.gerber || []).map(x => x.orig_name).join(', ') || 'Chưa nộp'],
                ['5', 'File Project Altium gốc', (f.project || []).map(x => x.orig_name).join(', ') || 'Chưa nộp']
            ].map(r => `
                <tr>
                    <td style="border:1px solid #cbd5e1; padding:6px; text-align:center;">${r[0]}</td>
                    <td style="border:1px solid #cbd5e1; padding:6px;">${r[1]}</td>
                    <td style="border:1px solid #cbd5e1; padding:6px;">${escapeHtml(r[2])}</td>
                </tr>
            `).join('');

            reportContainer.innerHTML = `
                <div class="report-page">
                    <div class="report-header">
                        <div style="font-size:11pt; font-weight:bold;">TRƯỜNG ĐẠI HỌC MỎ - ĐỊA CHẤT</div>
                        <div style="font-size:10pt;">KHOA CƠ - ĐIỆN | BỘ MÔN KỸ THUẬT ĐIỆN - ĐIỆN TỬ</div>
                        <h1 style="font-size:14pt; color:#1e3a8a; margin-top:8px;">PHIẾU XÁC NHẬN NỘP BÀI KIỂM TRA THỰC HÀNH THIẾT KẾ MẠCH IN</h1>
                        <div style="font-size:11pt;">Học phần: <strong>7090324 - Thiết kế mạch in</strong></div>
                    </div>

                    <div class="report-info-grid">
                        <div><strong>Họ và tên sinh viên:</strong> ${escapeHtml(state.student.name)}</div>
                        <div><strong>Mã sinh viên:</strong> ${escapeHtml(state.student.id)}</div>
                        <div><strong>Học phần:</strong> 7090324 - Thiết kế mạch in</div>
                        <div><strong>Đề thi được giao:</strong> ${escapeHtml(exam.title)} (Mã đề ${exam.code})</div>
                        <div><strong>Thư mục lưu Drive:</strong> ${escapeHtml(state.student.name)}_${escapeHtml(state.student.id)}</div>
                        <div><strong>Ngày in phiếu:</strong> ${new Date().toLocaleDateString('vi-VN')}</div>
                    </div>

                    <h3 style="font-size:11pt; color:#1e3a8a; margin:10px 0 6px;">Danh sách hồ sơ thiết kế đã nộp</h3>
                    <table style="width:100%; border-collapse:collapse; font-size:9.5pt;">
                        <thead>
                            <tr style="background:#f1f5f9;">
                                <th style="border:1px solid #cbd5e1; padding:6px;">STT</th>
                                <th style="border:1px solid #cbd5e1; padding:6px;">Hạng mục</th>
                                <th style="border:1px solid #cbd5e1; padding:6px;">Tên file đã nộp</th>
                            </tr>
                        </thead>
                        <tbody>${rows}</tbody>
                    </table>

                    <div style="margin-top:45px; display:flex; justify-content:space-between; page-break-inside:avoid;">
                        <div style="text-align:center; width:240px;">
                            <strong>Sinh viên xác nhận</strong><br>
                            <span style="font-size:8.5pt;">(Ký và ghi rõ họ tên)</span><br><br><br><br>
                            <strong>${escapeHtml(state.student.name)}</strong>
                        </div>
                        <div style="text-align:center; width:240px;">
                            <strong>Giảng viên coi thi / chấm bài</strong><br>
                            <span style="font-size:8.5pt;">(Ký và ghi điểm)</span><br><br><br><br>
                            <strong>ThS. Nguyễn Tiến Sỹ</strong>
                        </div>
                    </div>
                </div>
            `;
            setTimeout(() => window.print(), 250);
        });
    }

    // ---------------------------------------------------------
    // BOOTSTRAP
    // ---------------------------------------------------------
    applyQueryParams();
    initLogin();
    initNavigation();
    renderAssignedExamSidebar();
    renderExamDetail();
    initUploadSlots();
    initIpcTab();
    initTeacherDashboard();
    initPdfExport();
    updateGasIndicator();
    checkCloudStatusOnStartup();

    document.getElementById('btnSubmitToDrive')?.addEventListener('click', handleStudentSubmit);

    if (state.lastRecord && state.student && state.lastRecord.student_id === state.student.id) {
        renderStudentReceipt(state.lastRecord);
    }

    detectBackend();
});
