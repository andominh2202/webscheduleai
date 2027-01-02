import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { BrandLogo } from '@/components/ui/brand-logo';

export const metadata = {
  title: 'Điều khoản sử dụng — WebSchedule',
  description: 'Điều khoản sử dụng dịch vụ quản lý lịch học WebSchedule.',
};

export default function TermsPage() {
  return (
    <div className="min-h-dvh bg-background text-foreground">
      <header className="border-b border-border/70 bg-card/60">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-2 font-bold">
            <BrandLogo size={28} className="w-7 h-7" />
            <span>WebSchedule</span>
          </Link>
          <Link
            href="/login"
            className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            Đăng nhập
          </Link>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-10 space-y-6 text-sm leading-relaxed">
        <div className="space-y-1.5">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Điều khoản sử dụng</h1>
          <p className="text-xs text-muted-foreground">Cập nhật lần cuối: 2026</p>
        </div>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">1. Phạm vi dịch vụ</h2>
          <p className="text-muted-foreground">
            WebSchedule là ứng dụng hỗ trợ sinh viên quản lý thời khóa biểu, môn học, bài tập, lịch thi, ghi chú buổi học và tính toán GPA/CPA cá nhân.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">2. Trách nhiệm tài khoản</h2>
          <p className="text-muted-foreground">
            Bạn chịu trách nhiệm bảo mật thông tin đăng nhập của mình và kiểm tra lại độ chính xác của dữ liệu sau khi sử dụng tính năng nhận diện ảnh OCR hoặc nhập từ Excel/CSV trước khi áp dụng cho lịch học thực tế.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">3. Sử dụng hợp lệ</h2>
          <p className="text-muted-foreground">
            Không sử dụng hệ thống cho mục đích phát tán nội dung độc hại, tấn công tự động hoặc vượt quá giới hạn tần suất yêu cầu của hệ thống.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">4. Quyền sở hữu dữ liệu &amp; Sao lưu</h2>
          <p className="text-muted-foreground">
            Dữ liệu lịch học và ghi chú thuộc quyền sở hữu của bạn. Bạn có thể chủ động xuất dữ liệu (Excel, CSV, iCalendar `.ics`, Markdown `.md`, JSON sao lưu) bất kỳ lúc nào trong phần Cài đặt.
          </p>
        </section>

        <div className="pt-4 border-t border-border flex flex-wrap gap-4 text-xs text-muted-foreground">
          <Link href="/privacy" className="text-primary hover:underline">
            Xem Chính sách bảo mật
          </Link>
          <Link href="/" className="hover:text-foreground">
            Quay về Trang chủ
          </Link>
        </div>
      </main>
    </div>
  );
}
