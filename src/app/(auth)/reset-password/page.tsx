'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft, CheckCircle2, Eye, EyeOff, KeyRound, Loader2 } from 'lucide-react';
import { BrandLogo } from '@/components/ui/brand-logo';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { toast } from '@/components/ui/toast';

function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const token = (searchParams.get('token') || '').trim();

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ password?: string; confirm?: string }>({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const nextErrors: { password?: string; confirm?: string } = {};
    if (!password) {
      nextErrors.password = 'Vui lòng nhập mật khẩu mới.';
    } else if (password.length < 8) {
      nextErrors.password = 'Mật khẩu mới phải có ít nhất 8 ký tự.';
    }
    if (!confirmPassword) {
      nextErrors.confirm = 'Vui lòng nhập lại mật khẩu xác nhận.';
    } else if (password !== confirmPassword) {
      nextErrors.confirm = 'Mật khẩu xác nhận không khớp.';
    }

    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    if (!token) {
      setFormError('Liên kết đặt lại mật khẩu bị thiếu mã xác thực. Vui lòng yêu cầu liên kết mới.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        const msg = data?.error || 'Không thể đặt lại mật khẩu.';
        setFormError(msg);
        toast.error(msg);
        return;
      }
      setDone(true);
      toast.success('Đã cập nhật mật khẩu mới thành công!');
    } catch {
      const msg = 'Lỗi kết nối khi đặt lại mật khẩu. Vui lòng thử lại.';
      setFormError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Card className="w-full max-w-md shadow-elevated border-border/90">
      <CardHeader className="text-center space-y-3 pb-4">
        <div className="flex justify-center">
          <BrandLogo size={44} className="w-11 h-11" />
        </div>
        <div className="space-y-1">
          <CardTitle className="text-2xl font-bold flex items-center justify-center gap-2">
            <KeyRound className="w-5 h-5 text-primary" />
            Đặt lại mật khẩu
          </CardTitle>
          <CardDescription>
            Tạo mật khẩu mới an toàn cho tài khoản WebSchedule của bạn
          </CardDescription>
        </div>
      </CardHeader>

      <CardContent>
        {done ? (
          <div className="space-y-4 text-center py-2">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <div className="space-y-1">
              <p className="font-semibold text-foreground">Mật khẩu đã được đặt lại</p>
              <p className="text-xs text-muted-foreground">
                Các phiên đăng nhập cũ đã được đăng xuất để bảo vệ tài khoản của bạn.
              </p>
            </div>
            <Button asChild className="w-full">
              <Link href="/login">Quay lại trang Đăng nhập</Link>
            </Button>
          </div>
        ) : !token ? (
          <div className="space-y-4 text-center py-2">
            <div
              role="alert"
              className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-xs text-destructive"
            >
              Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn. Vui lòng quay lại trang Đăng nhập và yêu cầu gửi lại liên kết.
            </div>
            <Button asChild variant="outline" className="w-full">
              <Link href="/login">Quay lại Đăng nhập</Link>
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            {formError && (
              <div
                role="alert"
                className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
              >
                {formError}
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="reset-password">
                Mật khẩu mới <span className="text-destructive">*</span>
              </Label>
              <div className="relative">
                <Input
                  id="reset-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  placeholder="Tối thiểu 8 ký tự"
                  className="pr-10"
                  aria-invalid={Boolean(fieldErrors.password)}
                  aria-describedby={fieldErrors.password ? 'reset-password-error' : undefined}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setFieldErrors((prev) => ({ ...prev, password: undefined }));
                    if (formError) setFormError('');
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Ẩn mật khẩu mới' : 'Hiện mật khẩu mới'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {fieldErrors.password && (
                <p id="reset-password-error" role="alert" className="text-xs text-destructive">
                  {fieldErrors.password}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="reset-confirm">
                Nhập lại mật khẩu mới <span className="text-destructive">*</span>
              </Label>
              <div className="relative">
                <Input
                  id="reset-confirm"
                  type={showConfirm ? 'text' : 'password'}
                  autoComplete="new-password"
                  placeholder="Nhập lại mật khẩu xác nhận"
                  className="pr-10"
                  aria-invalid={Boolean(fieldErrors.confirm)}
                  aria-describedby={fieldErrors.confirm ? 'reset-confirm-error' : undefined}
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    setFieldErrors((prev) => ({ ...prev, confirm: undefined }));
                    if (formError) setFormError('');
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowConfirm((prev) => !prev)}
                  aria-label={showConfirm ? 'Ẩn mật khẩu xác nhận' : 'Hiện mật khẩu xác nhận'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {fieldErrors.confirm && (
                <p id="reset-confirm-error" role="alert" className="text-xs text-destructive">
                  {fieldErrors.confirm}
                </p>
              )}
            </div>

            <Button type="submit" className="w-full" disabled={submitting}>
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Đang cập nhật...
                </>
              ) : (
                'Cập nhật mật khẩu mới'
              )}
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}

export default function ResetPasswordPage() {
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="min-h-dvh flex flex-col justify-center items-center bg-background relative overflow-hidden p-4 sm:p-6 focus:outline-none"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 bg-gradient-to-br from-primary/10 via-background to-indigo-500/10"
      />
      <div className="w-full max-w-md space-y-4">
        <Link
          href="/login"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors rounded-lg px-2 py-1"
        >
          <ArrowLeft className="w-4 h-4" />
          Quay lại Đăng nhập
        </Link>

        <Suspense
          fallback={
            <Card className="p-8 text-center text-sm text-muted-foreground">
              Đang tải...
            </Card>
          }
        >
          <ResetPasswordForm />
        </Suspense>
      </div>
    </main>
  );
}
