import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { BrandLogo } from '@/components/ui/brand-logo';

export const metadata = {
  title: 'Chính sách bảo mật — WebSchedule',
  description: 'Chính sách bảo mật và xử lý dữ liệu người dùng trên WebSchedule.',
};

export default function PrivacyPage() {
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
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Chính sách bảo mật</h1>
          <p className="text-xs text-muted-foreground">Cập nhật lần cuối: 2026</p>
        </div>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">1. Thông tin chúng tôi lưu trữ</h2>
          <p className="text-muted-foreground">
            WebSchedule chỉ lưu các thông tin tối thiểu cần thiết để vận hành tài khoản và thời khóa biểu của bạn: họ tên, tên đăng nhập, địa chỉ email, mật khẩu dạng băm an toàn (không bao giờ lưu văn bản thuần) cùng dữ liệu học tập bạn tự nhập.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">2. Xử lý ảnh OCR</h2>
          <p className="text-muted-foreground">
            Ảnh chụp thời khóa biểu hoặc lịch thi bạn tải lên để nhận diện OCR chỉ được gửi trực tiếp để trích xuất bảng lịch học theo yêu cầu và không được lưu trữ lâu dài trên máy chủ WebSchedule.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">3. Quyền kiểm soát của người dùng</h2>
          <p className="text-muted-foreground">
            Bạn có thể đổi mật khẩu, tạo mới mã liên kết lịch `.ics` / Widget, xuất toàn bộ dữ liệu hoặc xóa dữ liệu học tập của mình trực tiếp trong mục Cài đặt.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">4. Liên hệ</h2>
          <p className="text-muted-foreground">
            Nếu có câu hỏi về quyền riêng tư hoặc cần hỗ trợ tài khoản, vui lòng liên hệ quản trị viên qua email{' '}
            <a href="mailto:support@webscheduleai.app" className="text-primary hover:underline">
              support@webscheduleai.app
            </a>
            .
          </p>
        </section>

        <div className="pt-4 border-t border-border flex flex-wrap gap-4 text-xs text-muted-foreground">
          <Link href="/terms" className="text-primary hover:underline">
            Xem Điều khoản sử dụng
          </Link>
          <Link href="/" className="hover:text-foreground">
            Quay về Trang chủ
          </Link>
        </div>
      </main>
    </div>
  );
}
