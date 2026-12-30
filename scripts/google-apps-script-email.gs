/**
 * Google Apps Script สำหรับส่งไฟล์ Excel (.xlsx) จากเว็บ CMP Smart Scanner เข้าอีเมล
 * ฟรี 100% ไม่ต้องผูกบัตรเครดิต ใช้งานผ่านมือถือและคอมฯ ได้ตลอด 24 ชม.
 *
 * วิธีตั้งค่า:
 * 1. ไปที่ https://script.google.com/ แล้วกด "New project" (โปรเจกต์ใหม่)
 * 2. ลบโค้ดเดิมทั้งหมด แล้ววางโค้ดไฟล์นี้ลงไป -> กดบันทึก (Ctrl+S)
 * 3. กดปุ่ม "Deploy" (ทำให้ใช้งานได้) มุมขวาบน -> เลือก "New deployment" (การทำให้ใช้งานได้รายการใหม่)
 *    - Select type (เลือกประเภท): Web app (เว็บแอป)
 *    - Execute as (ดำเนินการในฐานะ): Me (ฉัน)
 *    - Who has access (ผู้ที่มีสิทธิ์เข้าถึง): Anyone (ทุกคน)
 * 4. กด Deploy -> อนุญาตสิทธิ์ (Authorize access) -> คัดลอก "Web app URL" ที่ลงท้ายด้วย /exec
 */

function doGet() {
  return ContentService
    .createTextOutput(JSON.stringify({ ok: true, service: 'CMP Email Relay Ready' }))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse({ ok: false, error: 'ไม่พบข้อมูลคำขอ' });
    }

    var data = JSON.parse(e.postData.contents);
    var to = String(data.to || '').trim();
    var fileName = String(data.fileName || 'CMP.xlsx').replace(/[\\/:*?"<>|]/g, '_');
    var fileBase64 = String(data.fileBase64 || '');
    var itemCount = Number(data.itemCount || 0);
    var subject = String(
      data.subject || ('ไฟล์จ่าหน้า CMP (' + itemCount + ' รายการ) - ' + fileName.replace(/\.xlsx$/i, ''))
    );

    if (!to || to.indexOf('@') === -1) {
      return jsonResponse({ ok: false, error: 'กรุณาระบุอีเมลปลายทางให้ถูกต้อง' });
    }
    if (!fileBase64) {
      return jsonResponse({ ok: false, error: 'ไม่พบข้อมูลไฟล์ Excel' });
    }

    var decodedBytes = Utilities.base64Decode(fileBase64);
    var excelBlob = Utilities.newBlob(
      decodedBytes,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      fileName
    );

    var htmlBody =
      '<div style="font-family: Tahoma, sans-serif; color: #023047; max-width: 560px; margin: 0 auto; padding: 24px; border: 1px solid #e2eef3; border-radius: 14px;">' +
      '  <div style="border-bottom: 3px solid #219EBC; padding-bottom: 12px; margin-bottom: 16px;">' +
      '    <h2 style="margin: 0; color: #023047; font-size: 18px;">ไฟล์จ่าหน้าไปรษณีย์ไทย (CMP)</h2>' +
      '  </div>' +
      '  <p style="font-size: 14px; line-height: 1.6;">' +
      '    แนบไฟล์ Excel <strong>' + escapeHtml(fileName) + '</strong> จำนวน <strong>' + itemCount + ' รายการ</strong> ' +
      '    สำหรับนำเข้าสู่ระบบ <a href="https://cmp.thailandpost.com/" style="color: #219EBC;">cmp.thailandpost.com</a>' +
      '  </p>' +
      '  <p style="font-size: 12px; color: #64748b; margin-top: 20px; border-top: 1px solid #edf2f7; padding-top: 12px;">' +
      '    ส่งอัตโนมัติจาก CMP Smart Scanner (ไม่จัดเก็บประวัติข้อมูลผู้ส่งและผู้รับ)' +
      '  </p>' +
      '</div>';

    GmailApp.sendEmail(
      to,
      subject,
      'แนบไฟล์ Excel ' + fileName + ' จำนวน ' + itemCount + ' รายการ สำหรับระบบ CMP ไปรษณีย์ไทย',
      {
        name: 'CMP Smart Scanner',
        htmlBody: htmlBody,
        attachments: [excelBlob],
      }
    );

    return jsonResponse({ ok: true, fileName: fileName, to: to });
  } catch (err) {
    return jsonResponse({
      ok: false,
      error: 'ส่งอีเมลไม่สำเร็จ: ' + (err && err.message ? err.message : String(err)),
    });
  }
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
