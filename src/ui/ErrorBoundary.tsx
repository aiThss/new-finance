import { Component, type ReactNode } from "react";

/** Lỗi ngoài dự kiến: hướng dẫn tải lại, và nhắc không xóa dữ liệu khi chưa sao lưu. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main role="alert" className="mx-auto flex min-h-dvh max-w-[420px] flex-col justify-center gap-4 px-6 text-center">
        <h1 className="text-[24px] font-bold">Màn hình này gặp lỗi</h1>
        <p className="text-muted">Sổ thu chi của bạn vẫn nằm trên máy. Tải lại thường là đủ. Đừng xóa dữ liệu trình duyệt hay dữ liệu ứng dụng khi chưa có bản sao lưu.</p>
        <button type="button" onClick={() => location.reload()} className="press mt-2 min-h-12 rounded-full bg-accent px-6 font-semibold text-on-accent">
          Tải lại
        </button>
      </main>
    );
  }
}
