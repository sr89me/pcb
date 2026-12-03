/**
 * GOOGLE APPS SCRIPT - TỰ ĐỘNG TẠO THƯ MỤC SINH VIÊN & LƯU BÀI THI THIẾT KẾ MẠCH IN (7090324)
 * Thư mục gốc Google Drive: https://drive.google.com/drive/folders/1skEPjSOQSnhoEoO1HF1t1QeWq1Q_lfgt
 *
 * HƯỚNG DẪN CÀI ĐẶT (2 PHÚT):
 * 1. Truy cập https://script.google.com bằng tài khoản Google sở hữu thư mục Drive trên.
 * 2. Nhấn "New project" (Dự án mới), xóa code mặc định và dán toàn bộ nội dung file này vào.
 * 3. Nhấn "Deploy" -> "New deployment" -> Chọn loại "Web app".
 *    - Description: PCB 7090324 Uploader
 *    - Execute as: Me (Tôi)
 *    - Who has access: Anyone (Bất kỳ ai)
 * 4. Nhấn "Deploy", cấp quyền truy cập Google Drive, rồi copy đường dẫn "Web app URL" (đuôi /exec).
 * 5. Dán URL đó vào mục "Cài đặt Google Drive & AI" trong Trang Giảng Viên của Website.
 */

const ROOT_FOLDER_ID = '1skEPjSOQSnhoEoO1HF1t1QeWq1Q_lfgt';

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function getOrCreateSubFolder(parentFolder, folderName) {
  const cleanName = String(folderName || 'Unknown')
    .replace(/[\\/:*?"<>|]/g, '_')
    .trim();
  const it = parentFolder.getFoldersByName(cleanName);
  if (it.hasNext()) {
    return it.next();
  }
  return parentFolder.createFolder(cleanName);
}

function upsertFile(folder, fileName, blob) {
  const existing = folder.getFilesByName(fileName);
  while (existing.hasNext()) {
    existing.next().setTrashed(true);
  }
  return folder.createFile(blob).setName(fileName);
}

function doGet(e) {
  try {
    const root = DriveApp.getFolderById(ROOT_FOLDER_ID);
    return jsonResponse({
      status: 'ok',
      message: 'Kết nối Google Drive thành công!',
      folderId: ROOT_FOLDER_ID,
      folderName: root.getName(),
      folderUrl: root.getUrl()
    });
  } catch (err) {
    return jsonResponse({
      status: 'error',
      message: 'Không truy cập được thư mục Drive: ' + err.toString()
    });
  }
}

function doPost(e) {
  try {
    const raw = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    const data = JSON.parse(raw);
    const action = data.action || 'initSubmission';
    const root = DriveApp.getFolderById(ROOT_FOLDER_ID);

    if (action === 'ping') {
      return jsonResponse({
        status: 'ok',
        folderId: ROOT_FOLDER_ID,
        folderName: root.getName(),
        folderUrl: root.getUrl()
      });
    }

    if (action === 'initSubmission') {
      const studentName = (data.studentName || 'SinhVien').trim();
      const studentId = (data.studentId || '000000').trim();
      const examId = String(data.examId || '01').padStart(2, '0');
      const examCode = data.examCode || '';

      // Tạo thư mục chính: Họ tên_Mã SV trong thư mục gốc 1skEPjSOQSnhoEoO1HF1t1QeWq1Q_lfgt
      const studentFolderName = studentName + '_' + studentId;
      const studentFolder = getOrCreateSubFolder(root, studentFolderName);

      // Tạo thư mục con theo đề thi
      const examFolderName = 'De_' + examId + (examCode ? '_MaDe_' + examCode : '');
      const examFolder = getOrCreateSubFolder(studentFolder, examFolderName);

      return jsonResponse({
        status: 'ok',
        studentFolderId: studentFolder.getId(),
        studentFolderName: studentFolder.getName(),
        studentFolderUrl: studentFolder.getUrl(),
        examFolderId: examFolder.getId(),
        examFolderName: examFolder.getName(),
        examFolderUrl: examFolder.getUrl()
      });
    }

    if (action === 'uploadFile') {
      const targetFolderId = data.folderId;
      if (!targetFolderId) {
        return jsonResponse({ status: 'error', message: 'Thiếu folderId để lưu file.' });
      }
      const folder = DriveApp.getFolderById(targetFolderId);
      const prefix = data.prefix ? (data.prefix + '_') : '';
      const rawName = (data.fileName || 'unnamed_file').replace(/[\\/:*?"<>|]/g, '_');
      const finalName = prefix + rawName;
      const mimeType = data.mimeType || 'application/octet-stream';
      const bytes = Utilities.base64Decode(data.base64Data || '');
      const blob = Utilities.newBlob(bytes, mimeType, finalName);

      const created = upsertFile(folder, finalName, blob);
      return jsonResponse({
        status: 'ok',
        fileId: created.getId(),
        fileName: created.getName(),
        fileUrl: created.getUrl()
      });
    }

    if (action === 'saveReport') {
      const targetFolderId = data.folderId;
      if (!targetFolderId) {
        return jsonResponse({ status: 'error', message: 'Thiếu folderId để lưu báo cáo.' });
      }
      const folder = DriveApp.getFolderById(targetFolderId);

      if (data.reportText) {
        const txtBlob = Utilities.newBlob(data.reportText, 'text/plain;charset=utf-8', '06_Bao_Cao_Cham_Diem_IPC.txt');
        upsertFile(folder, '06_Bao_Cao_Cham_Diem_IPC.txt', txtBlob);
      }
      if (data.reportJson) {
        const jsonStr = JSON.stringify(data.reportJson, null, 2);
        const jsonBlob = Utilities.newBlob(jsonStr, 'application/json;charset=utf-8', '06_Ket_Qua_IPC.json');
        upsertFile(folder, '06_Ket_Qua_IPC.json', jsonBlob);
      }
      return jsonResponse({
        status: 'ok',
        folderUrl: folder.getUrl()
      });
    }

    return jsonResponse({ status: 'error', message: 'Action không hợp lệ: ' + action });
  } catch (err) {
    return jsonResponse({ status: 'error', message: err.toString() });
  }
}
