/**
 * MAIN APP CONTROLLER - 7090324 THIẾT KẾ MẠCH IN
 * Kiểm tra thực hành Thiết kế mạch in:
 * - Đăng nhập Họ tên + MSSV (Học phần cố định 7090324 - Thiết kế mạch in)
 * - 6 đề thi giữa kỳ mới cập nhật (150 phút) + Bảng ràng buộc Footprint
 * - Upload 5 hạng mục + Tự động tạo thư mục Google Drive + Đồng bộ Cloud Realtime (GitHub Pages)
 * - Đánh giá tự động theo tiêu chuẩn IPC & DFM + Xuất báo cáo PDF / CSV
 */

document.addEventListener('DOMContentLoaded', () => {
    const DEFAULT_FIREBASE_DB_URL = 'https://fpga-tangnano9k-default-rtdb.asia-southeast1.firebasedatabase.app';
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
function doGet() {
  try {
    const root = DriveApp.getFolderById(ROOT_FOLDER_ID);
    return jsonResponse({ status: 'ok', folderId: ROOT_FOLDER_ID, folderName: root.getName(), folderUrl: root.getUrl() });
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
        currentExamId: Number(localStorage.getItem('pcb_current_exam')) || 1,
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

    function getSysConfig() {
        const savedFb = (localStorage.getItem('pcb_firebase_url') || '').trim().replace(/\/+$/, '');
        return {
            gasUrl: (localStorage.getItem('pcb_gas_url') || '').trim(),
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
            el.innerHTML = '<span class="badge badge-easy">✓ Đã kết nối Google Drive Auto-Folder</span>';
        } else if (state.hasFlaskBackend) {
            el.innerHTML = '<span class="badge badge-medium">💾 Lưu cục bộ + Sẵn sàng gắn GAS Drive</span>';
        } else {
            el.innerHTML = '<span class="badge badge-medium">⚠️ Chưa gắn link GAS Drive (Cài trong Trang Giảng Viên)</span>';
        }
    }

    function getCurrentExam() {
        return PCB_EXAMS.find(e => e.id === state.currentExamId) || PCB_EXAMS[0];
    }

    // ---------------------------------------------------------
    // 1. LOGIN MODAL (FIXED COURSE CODE 7090324)
    // ---------------------------------------------------------
    function initLogin() {
        const modal = document.getElementById('loginModal');
        const form = document.getElementById('loginForm');
        const courseInput = document.getElementById('inputCourseCode');
        if (courseInput) {
            courseInput.value = COURSE_INFO.displayLabel;
            courseInput.readOnly = true;
        }

        function refreshStudentHeader() {
            if (!state.student) return;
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
            const examId = Number(document.getElementById('inputLoginExam').value) || 1;
            if (!name || !id) {
                alert('Vui lòng nhập đầy đủ Họ và tên và Mã sinh viên!');
                return;
            }
            state.student = { name, id, courseCode: COURSE_INFO.displayLabel };
            localStorage.setItem('pcb_student', JSON.stringify(state.student));
            state.currentExamId = examId;
            localStorage.setItem('pcb_current_exam', String(examId));
            modal.style.display = 'none';
            refreshStudentHeader();
            renderExamSidebar();
            renderExamDetail();
        });

        document.getElementById('btnLogout')?.addEventListener('click', () => {
            if (state.student) {
                document.getElementById('inputStudentName').value = state.student.name || '';
                document.getElementById('inputStudentId').value = state.student.id || '';
                document.getElementById('inputLoginExam').value = String(state.currentExamId || 1);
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
    // 3. EXAM SIDEBAR & SPECIFICATION RENDERING
    // ---------------------------------------------------------
    function renderExamSidebar() {
        const list = document.getElementById('wsExamListSidebar');
        if (!list) return;
        list.innerHTML = PCB_EXAMS.map(ex => {
            const subKey = state.student ? `${ipcGraderEngine.stripAccents(state.student.id)}_de${String(ex.id).padStart(2, '0')}` : '';
            const rec = state.localSubmissions[subKey];
            const active = ex.id === state.currentExamId;
            return `
                <div class="ws-lab-item ${active ? 'active' : ''}" data-exam-id="${ex.id}">
                    <div class="ws-lab-item-title">${escapeHtml(ex.shortName)}</div>
                    <div class="ws-lab-item-sub">
                        <span>Mã đề ${ex.code} • ${ex.targetWidthMm}×${ex.targetHeightMm}mm</span>
                        <span style="color:${rec ? 'var(--accent-green)' : 'var(--text-subtle)'}; font-weight:700;">
                            ${rec ? `✓ ${rec.grade?.score_10 ?? '-'}/10` : 'Chưa nộp'}
                        </span>
                    </div>
                </div>
            `;
        }).join('');

        list.querySelectorAll('.ws-lab-item').forEach(item => {
            item.addEventListener('click', () => {
                state.currentExamId = Number(item.dataset.examId);
                localStorage.setItem('pcb_current_exam', String(state.currentExamId));
                renderExamSidebar();
                renderExamDetail();
            });
        });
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
            document.getElementById('gradeResultContainer').innerHTML = '';
        });
    }

    // ---------------------------------------------------------
    // 5. GOOGLE DRIVE UPLOAD (GAS) + CLOUD SYNC + IPC GRADING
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

    function buildVietnameseTextReport(record) {
        const g = record.grade || {};
        const lines = [
            '======================================================================',
            'BÁO CÁO ĐÁNH GIÁ THỰC HÀNH THIẾT KẾ MẠCH IN (7090324)',
            'Trường Đại Học Mỏ - Địa Chất | Bộ môn Kỹ thuật Điện - Điện tử',
            '======================================================================',
            `Họ và tên sinh viên : ${record.student_name}`,
            `Mã sinh viên        : ${record.student_id}`,
            `Học phần            : 7090324 - Thiết kế mạch in`,
            `Đề thi              : ${record.exam_title} (Mã đề: ${record.exam_code})`,
            `Thời gian nộp bài   : ${new Date(record.submitted_at).toLocaleString('vi-VN')}`,
            '----------------------------------------------------------------------',
            `ĐIỂM THỰC HÀNH (THANG 10): ${g.score_10} / 10  (${g.score_100} / 100)`,
            `TRẠNG THÁI               : ${g.status}`,
            `PHƯƠNG PHÁP ĐÁNH GIÁ     : ${g.ai_mode}`,
            `NHẬN XÉT CHUNG           : ${g.summary}`,
            '----------------------------------------------------------------------',
            'CHI TIẾT KIỂM TRA THEO TIÊU CHUẨN IPC & DFM:'
        ];
        (g.checks || []).forEach((c, idx) => {
            lines.push(`${idx + 1}. [${c.pass ? 'ĐẠT' : 'LƯU Ý'}] ${c.standard} - ${c.name} (${c.points}): ${c.msg}`);
        });
        if ((g.improvements || []).length) {
            lines.push('----------------------------------------------------------------------');
            lines.push('KHUYẾN NGHỊ HOÀN THIỆN:');
            g.improvements.forEach(imp => lines.push(`- ${imp}`));
        }
        return lines.join('\n');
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
        const allUploads = [];
        const prefixMap = {
            schematic: '01_Schematic',
            layout: '02_Layout',
            bom: '03_BoM',
            gerber: '04_Gerber',
            project: '05_Project'
        };
        Object.keys(prefixMap).forEach(slotKey => {
            (state.slots[slotKey] || []).forEach(file => {
                allUploads.push({ file, prefix: prefixMap[slotKey] });
            });
        });

        for (let i = 0; i < allUploads.length; i++) {
            const { file, prefix } = allUploads[i];
            const pct = 35 + ((i + 1) / Math.max(1, allUploads.length)) * 50;
            setProgress(true, `Đang đẩy lên Google Drive (${i + 1}/${allUploads.length}): ${file.name}`, pct);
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
        }

        setProgress(true, 'Đang lưu báo cáo đánh giá chuẩn IPC vào thư mục Drive...', 90);
        await fetch(gasUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify({
                action: 'saveReport',
                folderId,
                reportText: buildVietnameseTextReport(record),
                reportJson: record
            })
        });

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
            grade: record.grade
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

    function renderGradeResultCard(record) {
        const container = document.getElementById('gradeResultContainer');
        if (!container || !record || !record.grade) return;
        const g = record.grade;
        const gerber = g.metrics?.gerber || {};
        const bom = g.metrics?.bom || {};
        const proj = g.metrics?.project || {};
        const circleBg = g.score_100 >= 80 ? 'linear-gradient(135deg, #059669, #0d9488)' :
                         g.score_100 >= 50 ? 'linear-gradient(135deg, #2563eb, #0284c7)' :
                         'linear-gradient(135deg, #dc2626, #b91c1c)';

        const checksHtml = (g.checks || []).map(c => `
            <div class="grade-check-item ${c.pass ? 'ok' : 'warn'}">
                <div style="display:flex; justify-content:space-between; gap:8px; font-weight:700;">
                    <span>${c.pass ? '✅' : '⚠️'} ${escapeHtml(c.standard)}</span>
                    <span class="badge ${c.pass ? 'badge-easy' : 'badge-hard'}">${escapeHtml(c.points || '')}</span>
                </div>
                <div style="font-weight:600; color:var(--text-main); margin-top:3px;">${escapeHtml(c.name)}</div>
                <div style="color:var(--text-muted); margin-top:2px;">${escapeHtml(c.msg)}</div>
            </div>
        `).join('');

        const driveBanner = record.drive_folder_url ? `
            <div style="background:#f0fdf4; border:1px solid #86efac; border-radius:8px; padding:0.7rem 1rem; margin-top:0.85rem; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
                <span style="font-size:0.84rem; color:#166534;">
                    📁 <strong>Thư mục lưu bài trên Google Drive:</strong> ${escapeHtml(record.student_name)}_${escapeHtml(record.student_id)}
                </span>
                <a href="${escapeHtml(record.drive_folder_url)}" target="_blank" class="btn-primary" style="background:#15803d; padding:0.4rem 0.85rem; font-size:0.78rem; text-decoration:none;">
                    Mở Thư Mục Drive ↗
                </a>
            </div>
        ` : '';

        container.innerHTML = `
            <div class="grade-result-card ${g.isPass ? 'pass' : 'fail'}">
                <div style="display:flex; gap:1rem; align-items:center; flex-wrap:wrap;">
                    <div class="grade-score-circle" style="background:${circleBg};">
                        <span style="font-size:1.55rem; line-height:1;">${g.score_10}</span>
                        <span style="font-size:0.7rem; opacity:0.9;">/ 10 điểm</span>
                    </div>
                    <div style="flex:1; min-width:250px;">
                        <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
                            <span class="badge ${g.isPass ? 'badge-easy' : 'badge-hard'}">${escapeHtml(g.status)} (${g.score_100}/100)</span>
                            <span class="badge badge-blue">📐 ${escapeHtml(g.ai_mode)}</span>
                        </div>
                        <h3 style="font-size:1.05rem; margin-top:6px; color:var(--text-main);">${escapeHtml(g.summary)}</h3>
                        <div style="font-size:0.8rem; color:var(--text-muted); margin-top:4px;">
                            <strong>Thông số đo thực tế:</strong>
                            BoM: ${bom.row_count || 0} dòng •
                            Kích thước Gerber: ${gerber.board_width_mm ? `${gerber.board_width_mm}×${gerber.board_height_mm} mm` : 'Chưa đo được'} •
                            Min Trace: ${gerber.min_trace_mm ? `${gerber.min_trace_mm} mm` : 'N/A'} •
                            Project files: ${(proj.files_found || []).length}
                        </div>
                    </div>
                </div>

                ${driveBanner}

                <div class="grade-checks-grid">${checksHtml}</div>

                ${(g.improvements || []).length ? `
                    <div style="margin-top:0.9rem; background:#fffbeb; border:1px solid #fde68a; border-radius:8px; padding:0.75rem 1rem; font-size:0.82rem;">
                        <strong style="color:#92400e;">💡 Khuyến nghị sửa lỗi / tối ưu theo chuẩn IPC:</strong>
                        <ul style="margin-top:4px; padding-left:1.25rem; color:#78350f;">
                            ${g.improvements.map(i => `<li>${escapeHtml(i)}</li>`).join('')}
                        </ul>
                    </div>
                ` : ''}
            </div>
        `;
    }

    async function handleGradeAndSubmit(uploadToDrive) {
        if (!state.student || !state.student.name || !state.student.id) {
            alert('Vui lòng đăng nhập thông tin sinh viên trước!');
            document.getElementById('loginModal').style.display = 'flex';
            return;
        }
        const totalSelected = Object.values(state.slots).reduce((acc, arr) => acc + arr.length, 0);
        if (totalSelected === 0) {
            alert('Vui lòng chọn ít nhất 1 file (khuyến nghị đủ 5 ô) trước khi kiểm tra hoặc nộp bài!');
            return;
        }
        if (uploadToDrive) {
            const missingSlots = ['schematic', 'layout', 'bom', 'gerber', 'project']
                .filter(k => (state.slots[k] || []).length === 0);
            if (missingSlots.length > 0) {
                const okProceed = confirm(`Bạn còn thiếu ${missingSlots.length} ô chưa upload (${missingSlots.join(', ')}). Điểm sẽ bị trừ phần thiếu. Bạn vẫn muốn nộp bài?`);
                if (!okProceed) return;
            }
        }

        const exam = getCurrentExam();
        const notes = document.getElementById('inputDesignNotes').value.trim();
        const { gasUrl, geminiKey } = getSysConfig();
        const btnSubmit = document.getElementById('btnSubmitToDriveAndGrade');
        const btnDry = document.getElementById('btnDryRunGrade');
        btnSubmit.disabled = true;
        btnDry.disabled = true;

        try {
            setProgress(true, 'Đang phân tích BoM, Gerber, Project & Chấm điểm theo chuẩn IPC...', 20);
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
                if (data.status !== 'ok') throw new Error(data.message || 'Lỗi server khi chấm bài');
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

            if (uploadToDrive && gasUrl) {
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
                    alert('Đã chấm điểm xong, nhưng lỗi đẩy lên Google Drive: ' + driveErr.message);
                }
            } else if (uploadToDrive && !gasUrl) {
                alert('Bài đã được chấm điểm' + (state.hasFlaskBackend ? ' và lưu tại máy chủ cục bộ' : '') + '.\nLưu ý: Giảng viên cần gắn link Google Apps Script (GAS) trong Trang Giảng Viên -> Cài Đặt để tự động tạo folder trên Google Drive.');
            }

            setProgress(true, 'Đang đồng bộ kết quả lên Cloud Realtime...', 96);
            state.lastRecord = record;
            state.localSubmissions[record.submission_id] = record;
            localStorage.setItem('pcb_last_record', JSON.stringify(record));
            localStorage.setItem('pcb_local_submissions', JSON.stringify(state.localSubmissions));

            await syncSubmissionToFirebase(record);
            renderGradeResultCard(record);
            renderExamSidebar();
            setProgress(false);
        } catch (err) {
            setProgress(false);
            alert('Có lỗi xảy ra: ' + err.message);
        } finally {
            btnSubmit.disabled = false;
            btnDry.disabled = false;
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
    // 7. TEACHER DASHBOARD, REALTIME SYNC & SYSTEM SETTINGS
    // ---------------------------------------------------------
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
            tbody.innerHTML = '<tr><td colspan="9" style="text-align:center; color:var(--text-subtle);">Chưa có bài nộp nào phù hợp bộ lọc.</td></tr>';
            return;
        }

        tbody.innerHTML = filtered.map((s, idx) => {
            const g = s.grade || {};
            const gb = g.metrics?.gerber || {};
            const dimStr = gb.board_width_mm ? `${gb.board_width_mm}×${gb.board_height_mm} mm` : 'N/A';
            const driveHref = s.drive_folder_url || COURSE_INFO.driveFolderUrl;
            return `
                <tr>
                    <td>${idx + 1}</td>
                    <td><strong>${escapeHtml(s.student_id)}</strong></td>
                    <td>${escapeHtml(s.student_name)}</td>
                    <td>Đề 0${s.exam_id} (Mã ${escapeHtml(s.exam_code || '')})</td>
                    <td>${escapeHtml(dimStr)}</td>
                    <td><strong style="color:${g.isPass ? 'var(--accent-green)' : 'var(--accent-red)'};">${g.score_10 ?? 0}/10</strong> <small>(${g.score_100 ?? 0}%)</small></td>
                    <td><span class="badge ${g.isPass ? 'badge-easy' : 'badge-hard'}">${escapeHtml(g.status || 'N/A')}</span></td>
                    <td><a href="${escapeHtml(driveHref)}" target="_blank" style="color:var(--accent-blue); font-weight:600;">📁 Mở Drive ↗</a></td>
                    <td>
                        <button type="button" class="btn-secondary btn-view-detail" data-sub-id="${escapeHtml(s.submission_id)}" style="padding:3px 9px; font-size:0.76rem;">
                            🔍 Chi tiết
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

    function openDetailModal(sub) {
        const modal = document.getElementById('submissionDetailModal');
        const g = sub.grade || {};
        document.getElementById('detailModalTitle').textContent = `${sub.student_name} (${sub.student_id}) — ${sub.exam_title}`;
        document.getElementById('detailModalSubtitle').textContent = `Học phần: 7090324 - Thiết kế mạch in | Nộp lúc: ${new Date(sub.submitted_at).toLocaleString('vi-VN')} | Điểm: ${g.score_10}/10`;

        const schFiles = sub.files?.schematic || [];
        const layFiles = sub.files?.layout || [];
        const imgGallery = (arr, title) => {
            const imgs = arr.filter(f => f.rel_path);
            if (!imgs.length) return '';
            return `
                <div style="margin-top:8px;">
                    <strong style="font-size:0.82rem;">${title}:</strong>
                    <div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:4px;">
                        ${imgs.map(f => `<img src="/api/submissions/file/${encodeURI(f.rel_path)}" style="max-height:150px; border:1px solid #cbd5e1; border-radius:6px; cursor:zoom-in;" onclick="document.getElementById('zoomedImgTag').src=this.src; document.getElementById('imageZoomModal').style.display='flex';">`).join('')}
                    </div>
                </div>
            `;
        };

        const bomRows = g.metrics?.bom?.preview_rows || [];
        const bomTable = bomRows.length ? `
            <div style="margin-top:10px;">
                <strong style="font-size:0.82rem;">Xem trước bảng BoM Excel (${g.metrics.bom.row_count} dòng):</strong>
                <div style="max-height:180px; overflow:auto; border:1px solid var(--border-color); border-radius:6px; margin-top:4px;">
                    <table class="data-table" style="font-size:0.75rem;">
                        ${bomRows.map((r, i) => `<tr>${r.map(c => i === 0 ? `<th>${escapeHtml(c)}</th>` : `<td>${escapeHtml(c)}</td>`).join('')}</tr>`).join('')}
                    </table>
                </div>
            </div>
        ` : '';

        document.getElementById('detailModalBody').innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
                <a href="${escapeHtml(sub.drive_folder_url || COURSE_INFO.driveFolderUrl)}" target="_blank" class="btn-primary" style="text-decoration:none; background:#059669; font-size:0.8rem;">
                    📁 Mở Thư Mục Google Drive Của Sinh Viên ↗
                </a>
                ${state.hasFlaskBackend ? `
                    <button type="button" id="btnRegradeSubmission" class="btn-primary" style="font-size:0.8rem;">
                        🔄 Chấm Lại Theo Chuẩn IPC
                    </button>
                ` : ''}
            </div>
            <p style="font-size:0.85rem; background:#f8fafc; padding:0.7rem; border-radius:8px; border:1px solid var(--border-color);">
                <strong>Nhận xét (${escapeHtml(g.ai_mode)}):</strong> ${escapeHtml(g.summary)}
            </p>
            ${imgGallery(schFiles, 'Ảnh Sơ đồ nguyên lý đã nộp')}
            ${imgGallery(layFiles, 'Ảnh PCB Layout đã nộp')}
            ${bomTable}
            <div class="grade-checks-grid" style="margin-top:12px;">
                ${(g.checks || []).map(c => `
                    <div class="grade-check-item ${c.pass ? 'ok' : 'warn'}">
                        <strong>${c.pass ? '✅' : '⚠️'} ${escapeHtml(c.standard)} (${escapeHtml(c.points)})</strong>
                        <div>${escapeHtml(c.name)}</div>
                        <div style="color:var(--text-muted);">${escapeHtml(c.msg)}</div>
                    </div>
                `).join('')}
            </div>
        `;

        document.getElementById('btnRegradeSubmission')?.addEventListener('click', async () => {
            const { geminiKey } = getSysConfig();
            const btn = document.getElementById('btnRegradeSubmission');
            btn.disabled = true;
            btn.textContent = 'Đang chấm lại...';
            try {
                const r = await fetch(`/api/regrade/${encodeURIComponent(sub.submission_id)}`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ gemini_api_key: geminiKey })
                });
                const d = await r.json();
                if (d.status === 'ok') {
                    await syncSubmissionToFirebase(d.record);
                    await loadTeacherSubmissions();
                    openDetailModal(d.record);
                }
            } finally {
                btn.disabled = false;
            }
        });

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

    function initTeacherDashboard() {
        document.getElementById('btnCloseDetailModal')?.addEventListener('click', () => {
            document.getElementById('submissionDetailModal').style.display = 'none';
        });
        document.getElementById('teacherSearchInput')?.addEventListener('input', renderTeacherTable);
        document.getElementById('teacherFilterExam')?.addEventListener('change', renderTeacherTable);
        document.getElementById('btnRefreshTeacherTable')?.addEventListener('click', loadTeacherSubmissions);
        document.getElementById('cloudStatusBadge')?.addEventListener('click', checkCloudStatusOnStartup);

        initAutoRefresh();

        document.getElementById('btnCopyClassLink')?.addEventListener('click', async () => {
            const { gasUrl, firebaseUrl } = getSysConfig();
            const url = new URL(window.location.href.split('?')[0]);
            if (gasUrl) url.searchParams.set('gas', gasUrl);
            if (firebaseUrl) url.searchParams.set('db', firebaseUrl);
            await navigator.clipboard.writeText(url.toString());
            alert('Đã copy đường dẫn lớp học cho sinh viên:\n' + url.toString());
        });

        document.getElementById('btnExportCsv')?.addEventListener('click', () => {
            if (!state.cachedSubmissions.length) {
                alert('Chưa có dữ liệu để xuất CSV!');
                return;
            }
            let csv = '\uFEFFSTT,Mã SV,Họ và Tên,Học phần,Đề thi,Điểm (Thang 10),Điểm (Thang 100),Trạng thái,Link Google Drive,Thời gian nộp\r\n';
            state.cachedSubmissions.forEach((s, i) => {
                const g = s.grade || {};
                const row = [
                    i + 1,
                    `'${s.student_id}`,
                    s.student_name,
                    '7090324 - Thiết kế mạch in',
                    `Đề 0${s.exam_id} (Mã ${s.exam_code || ''})`,
                    g.score_10 ?? 0,
                    g.score_100 ?? 0,
                    g.status || '',
                    s.drive_folder_url || COURSE_INFO.driveFolderUrl,
                    s.submitted_at ? new Date(s.submitted_at).toLocaleString('vi-VN') : ''
                ];
                csv += row.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',') + '\r\n';
            });
            const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = `Bang_Diem_7090324_${new Date().toISOString().slice(0, 10)}.csv`;
            a.click();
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
            alert('Đã copy mã Google Apps Script (Code.gs)! Hãy dán vào script.google.com và Deploy -> Web app.');
        });
        document.getElementById('btnTestGasConnection')?.addEventListener('click', async () => {
            const url = document.getElementById('inputGasUrl').value.trim();
            const statusEl = document.getElementById('gasTestStatus');
            if (!url) {
                statusEl.innerHTML = '<span style="color:#dc2626;">Vui lòng nhập URL Google Apps Script.</span>';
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
                statusEl.innerHTML = `<span style="color:#dc2626;">❌ Lỗi kết nối (${escapeHtml(err.message)}): Link GAS đang yêu cầu đăng nhập Google.<br>Hãy kiểm tra lại mục <strong>Who has access (Ai có quyền truy cập)</strong> khi Deploy: phải chọn đúng <strong>Anyone (Bất kỳ ai)</strong> (không phải <em>Only myself</em> hay <em>Anyone with Google account</em>). <a href="${escapeHtml(url)}" target="_blank" style="color:#2563eb; text-decoration:underline;">Mở thử link GAS ↗</a></span>`;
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
    // 8. PRINTABLE PDF REPORT EXPORT
    // ---------------------------------------------------------
    function initPdfExport() {
        document.getElementById('btnPrintPdfReport')?.addEventListener('click', () => {
            if (!state.student || !state.student.name) {
                alert('Vui lòng đăng nhập sinh viên trước khi xuất báo cáo!');
                return;
            }
            const exam = getCurrentExam();
            const rec = state.lastRecord || {};
            const g = rec.grade || {};
            const reportContainer = document.getElementById('pdfReportContainer');

            const checksRows = (g.checks || []).map((c, idx) => `
                <tr>
                    <td style="border:1px solid #cbd5e1; padding:5px;">${idx + 1}</td>
                    <td style="border:1px solid #cbd5e1; padding:5px;">${escapeHtml(c.standard)} - ${escapeHtml(c.name)}</td>
                    <td style="border:1px solid #cbd5e1; padding:5px; text-align:center;">${escapeHtml(c.points)}</td>
                    <td style="border:1px solid #cbd5e1; padding:5px;">${c.pass ? 'ĐẠT' : 'LƯU Ý'}: ${escapeHtml(c.msg)}</td>
                </tr>
            `).join('');

            reportContainer.innerHTML = `
                <div class="report-page">
                    <div class="report-header">
                        <div style="font-size:11pt; font-weight:bold;">TRƯỜNG ĐẠI HỌC MỎ - ĐỊA CHẤT</div>
                        <div style="font-size:10pt;">KHOA CƠ - ĐIỆN | BỘ MÔN KỸ THUẬT ĐIỆN - ĐIỆN TỬ</div>
                        <h1 style="font-size:14pt; color:#1e3a8a; margin-top:8px;">BÁO CÁO KIỂM TRA THỰC HÀNH THIẾT KẾ MẠCH IN</h1>
                        <div style="font-size:11pt;">Học phần: <strong>7090324 - Thiết kế mạch in</strong></div>
                    </div>

                    <div class="report-info-grid">
                        <div><strong>Họ và tên sinh viên:</strong> ${escapeHtml(state.student.name)}</div>
                        <div><strong>Mã sinh viên:</strong> ${escapeHtml(state.student.id)}</div>
                        <div><strong>Học phần:</strong> 7090324 - Thiết kế mạch in</div>
                        <div><strong>Đề thi:</strong> ${escapeHtml(exam.title)} (Mã đề ${exam.code})</div>
                        <div><strong>Điểm thực hành (Chuẩn IPC):</strong> ${g.score_10 !== undefined ? `${g.score_10}/10 (${g.score_100}/100)` : 'Chưa chấm'}</div>
                        <div><strong>Ngày xuất báo cáo:</strong> ${new Date().toLocaleDateString('vi-VN')}</div>
                    </div>

                    <div style="font-size:10pt; margin-bottom:10px;">
                        <strong>Thư mục lưu trữ Google Drive:</strong> ${escapeHtml(rec.drive_folder_url || COURSE_INFO.driveFolderUrl)}
                    </div>

                    <h3 style="font-size:11pt; color:#1e3a8a; margin:10px 0 6px;">Kết quả đánh giá tự động theo tiêu chuẩn IPC &amp; DFM</h3>
                    <table style="width:100%; border-collapse:collapse; font-size:9.5pt;">
                        <thead>
                            <tr style="background:#f1f5f9;">
                                <th style="border:1px solid #cbd5e1; padding:5px;">STT</th>
                                <th style="border:1px solid #cbd5e1; padding:5px;">Tiêu chuẩn &amp; Hạng mục</th>
                                <th style="border:1px solid #cbd5e1; padding:5px;">Điểm</th>
                                <th style="border:1px solid #cbd5e1; padding:5px;">Kết quả đánh giá</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${checksRows || '<tr><td colspan="4" style="border:1px solid #cbd5e1; padding:6px;">Chưa thực hiện đánh giá.</td></tr>'}
                        </tbody>
                    </table>

                    <div style="margin-top:40px; display:flex; justify-content:space-between; page-break-inside:avoid;">
                        <div style="text-align:center; width:240px;">
                            <strong>Sinh viên thực hiện</strong><br>
                            <span style="font-size:8.5pt;">(Ký và ghi rõ họ tên)</span><br><br><br><br>
                            <strong>${escapeHtml(state.student.name)}</strong>
                        </div>
                        <div style="text-align:center; width:240px;">
                            <strong>Giảng viên chấm bài</strong><br>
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
    renderExamSidebar();
    renderExamDetail();
    initUploadSlots();
    initIpcTab();
    initTeacherDashboard();
    initPdfExport();
    checkCloudStatusOnStartup();

    document.getElementById('btnDryRunGrade')?.addEventListener('click', () => handleGradeAndSubmit(false));
    document.getElementById('btnSubmitToDriveAndGrade')?.addEventListener('click', () => handleGradeAndSubmit(true));

    if (state.lastRecord) {
        renderGradeResultCard(state.lastRecord);
    }

    detectBackend();
});
