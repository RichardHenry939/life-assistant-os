// Khung i18n nhẹ: tiếng Việt là văn bản gốc trong HTML/JS; tiếng Anh = thay chữ khớp NGUYÊN VĂN trong các phần chính (điều hướng, tiêu đề tab, nút chung, Cài đặt).
// Đi tắt: chưa dịch nội dung động (thẻ, thông báo, dữ liệu); thêm từ vào EN khi cần. Đổi lại vi thì tải lại trang.
export const EN = {
  'Thời khoá biểu': 'Timetable', 'Thời khoá biểu toàn kỳ': 'Semester timetable', 'Ví thời gian': 'Time wallet', 'Học tập': 'Study', 'Ngoại khoá': 'Activities',
  'Học bổng & Hành chính': 'Scholarships & Admin', 'Tài liệu': 'Documents', 'Trợ lý': 'Assistant', 'Cài đặt': 'Settings',
  'Học kỳ': 'Semester', 'Ngoại ngữ': 'Languages', 'ĐK tốt nghiệp': 'Graduation', 'GDTC': 'Physical ed.', 'Hè': 'Summer', 'Học lại': 'Retake',
  'Sự kiện & hoạt động': 'Events & activities', 'Hoạt động của tôi': 'My activities', 'Điểm rèn luyện': 'Conduct score', 'Fitness': 'Fitness',
  'Học bổng': 'Scholarships', 'Hành chính': 'Admin', 'Hành chính & đặt vé': 'Admin & tickets', 'Inbox tài liệu': 'Document inbox',
  'Chatbot hỗ trợ': 'Chat assistant', 'Giới thiệu': 'About', 'Phòng họp': 'Meeting room', 'Phòng họp AI': 'AI meeting room', 'Mô hình AI': 'AI models', 'Nguồn tin': 'Sources',
  'Chào bạn': 'Hello', 'Trang chủ': 'Home', 'Đổi ảnh nền': 'Change background',
  'Lưu': 'Save', 'Bỏ thay đổi': 'Discard changes', 'Huỷ': 'Cancel', 'Hủy': 'Cancel', 'Xác nhận': 'Confirm', 'Thêm': 'Add', 'Xoá': 'Delete', 'Sửa': 'Edit',
  'Hoàn tác': 'Undo', '↶ Hoàn tác': '↶ Undo', 'Đăng nhập lại': 'Sign in again', 'Mở Trợ lý': 'Open assistant', 'Hỏi': 'Ask', 'Hỏi nhanh AI': 'Quick AI',
  'Tuần trước': 'Previous week', 'Tuần này': 'This week', 'Tuần sau': 'Next week', 'Lịch thi': 'Exams', 'Đúng giờ và dậy': 'On time & wake up',
  'Ngủ sớm tối nay': 'Early night tonight', 'Bật ngủ sớm': 'Turn on early night', 'Tắt ngủ sớm': 'Turn off early night',
  'Trường và giao diện': 'School & appearance', 'Giao diện': 'Appearance', 'Ảnh': 'Images', 'Chọn ảnh': 'Choose image', 'Về mặc định': 'Reset to default',
  'Đăng nhập và nguồn tin': 'Sign-in and sources', 'Mở Nguồn tin': 'Open sources', 'Việc nền (nhịp đồng bộ)': 'Background jobs', 'Tài liệu và Inbox': 'Documents and inbox',
  'Giờ ngủ': 'Sleep hours', 'Khung ăn': 'Meal times', 'Ngủ sớm': 'Early night', 'Khối trang chủ': 'Home blocks', 'Khoá API': 'API keys', 'Dữ liệu trên máy': 'Local data',
  'Không chỉnh ở đây (chốt an toàn)': 'Not editable here (safety locks)', 'có hiệu lực ngay': 'applies now', 'chờ dịch vụ': 'waiting for service',
  'Đang chờ dữ liệu': 'Waiting for data', 'Đang chờ máy chủ': 'Waiting for server',
};

/** Thay chữ khớp nguyên văn trong vùng `root` (mặc định cả trang). Chỉ text node, không đụng thuộc tính / mã. */
export function apply(lang, root = document.body) {
  if (lang !== 'en' || !root) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const t = n.nodeValue.trim();
    if (!t || !Object.hasOwn(EN, t)) continue;
    if (n.parentElement?.closest('script, style, textarea, input, .uc-nodict')) continue;
    n.nodeValue = n.nodeValue.replace(t, EN[t]);
  }
  document.documentElement.lang = 'en';
}
