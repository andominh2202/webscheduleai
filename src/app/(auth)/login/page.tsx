'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { signIn } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  LogIn,
  Mail,
  UserPlus,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { BrandLogo } from '@/components/ui/brand-logo';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { toast } from '@/components/ui/toast';
import { USERNAME_INVALID_MSG, USERNAME_REGEX } from '@/lib/validations';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface LoginFieldErrors {
  identifier?: string;
  password?: string;
}

interface RegisterFieldErrors {
  name?: string;
  username?: string;
  email?: string;
  password?: string;
  confirm?: string;
  terms?: string;
}

export default function LoginPage() {
  const router = useRouter();
  const [tab, setTab] = useState<'login' | 'register'>('login');

  // Login state
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loginFieldErrors, setLoginFieldErrors] = useState<LoginFieldErrors>({});
  const [rememberMe, setRememberMe] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);

  // Forgot password modal state
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotFieldError, setForgotFieldError] = useState('');
  const [forgotError, setForgotError] = useState('');
  const [forgotSuccess, setForgotSuccess] = useState('');
  const [forgotLoading, setForgotLoading] = useState(false);

  // Register state
  const [regName, setRegName] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirm, setRegConfirm] = useState('');
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [regError, setRegError] = useState('');
  const [regFieldErrors, setRegFieldErrors] = useState<RegisterFieldErrors>({});
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [showRegConfirm, setShowRegConfirm] = useState(false);
  const [regLoading, setRegLoading] = useState(false);

  // Sync ?tab=register and restore remembered identifier
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('tab') === 'register') {
        setTab('register');
      } else {
        setTab('login');
      }
      const savedIdentifier =
        localStorage.getItem('__ws_remember_identifier') ||
        localStorage.getItem('__ws_remember_email');
      if (savedIdentifier) {
        setIdentifier(savedIdentifier);
        setRememberMe(true);
      }
    } catch {
      // ignore
    }
  }, []);

  const handleTabChange = (nextTab: 'login' | 'register') => {
    setTab(nextTab);
    setLoginError('');
    setRegError('');
    setLoginFieldErrors({});
    setRegFieldErrors({});
    router.replace(nextTab === 'register' ? '/login?tab=register' : '/login', {
      scroll: false,
    });
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');

    const trimmedId = identifier.trim();
    const nextFieldErrors: LoginFieldErrors = {};
    if (!trimmedId) {
      nextFieldErrors.identifier = 'Vui lòng nhập Email hoặc Tên đăng nhập.';
    }
    if (!password) {
      nextFieldErrors.password = 'Vui lòng nhập mật khẩu.';
    }
    setLoginFieldErrors(nextFieldErrors);
    if (Object.keys(nextFieldErrors).length > 0) {
      return;
    }

    setLoading(true);
    try {
      const result = await signIn('credentials', {
        identifier: trimmedId,
        password,
        redirect: false,
      });

      if (!result || result.error || result.ok === false) {
        const msg = 'Email / Tên đăng nhập chưa tồn tại hoặc mật khẩu không đúng.';
        setLoginError(msg);
        toast.error(msg);
      } else {
        try {
          if (rememberMe) {
            localStorage.setItem('__ws_remember_identifier', trimmedId);
            localStorage.removeItem('__ws_remember_email');
          } else {
            localStorage.removeItem('__ws_remember_identifier');
            localStorage.removeItem('__ws_remember_email');
          }
        } catch {
          // ignore
        }
        toast.success('Đăng nhập thành công!');
        router.push('/dashboard');
        router.refresh();
      }
    } catch {
      const msg = 'Đã xảy ra lỗi kết nối khi đăng nhập. Vui lòng thử lại.';
      setLoginError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setForgotError('');
    setForgotSuccess('');

    const cleanEmail = forgotEmail.trim();
    if (!cleanEmail) {
      setForgotFieldError('Vui lòng nhập địa chỉ email của tài khoản.');
      return;
    }
    if (!EMAIL_RE.test(cleanEmail)) {
      setForgotFieldError('Địa chỉ email không đúng định dạng.');
      return;
    }
    setForgotFieldError('');
    setForgotLoading(true);

    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        const msg =
          data?.error || 'Không thể gửi yêu cầu đặt lại mật khẩu lúc này. Vui lòng thử lại sau.';
        setForgotError(msg);
        return;
      }
      setForgotSuccess(
        data?.message ||
          'Nếu email tồn tại trong hệ thống, liên kết đặt lại mật khẩu đã được gửi (hiệu lực 30 phút).'
      );
    } catch {
      setForgotError('Lỗi kết nối khi gửi yêu cầu. Vui lòng thử lại.');
    } finally {
      setForgotLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegError('');

    const nextFieldErrors: RegisterFieldErrors = {};
    if (!regName.trim()) {
      nextFieldErrors.name = 'Vui lòng nhập họ và tên.';
    } else if (regName.trim().length < 2) {
      nextFieldErrors.name = 'Họ và tên phải có ít nhất 2 ký tự.';
    }

    const cleanUsername = regUsername.trim().toLowerCase();
    if (!cleanUsername) {
      nextFieldErrors.username = 'Vui lòng nhập tên đăng nhập (3–30 ký tự).';
    } else if (cleanUsername.includes('@') || !USERNAME_REGEX.test(cleanUsername)) {
      nextFieldErrors.username = USERNAME_INVALID_MSG;
    }

    const cleanEmail = regEmail.trim();
    if (!cleanEmail) {
      nextFieldErrors.email = 'Vui lòng nhập địa chỉ email.';
    } else if (!EMAIL_RE.test(cleanEmail)) {
      nextFieldErrors.email = 'Vui lòng nhập email hợp lệ.';
    }

    if (!regPassword) {
      nextFieldErrors.password = 'Vui lòng nhập mật khẩu.';
    } else if (regPassword.length < 8) {
      nextFieldErrors.password = 'Mật khẩu phải có ít nhất 8 ký tự.';
    }

    if (!regConfirm) {
      nextFieldErrors.confirm = 'Vui lòng nhập lại mật khẩu xác nhận.';
    } else if (regPassword !== regConfirm) {
      nextFieldErrors.confirm = 'Mật khẩu xác nhận không khớp.';
    }

    if (!acceptTerms) {
      nextFieldErrors.terms =
        'Vui lòng đồng ý với Điều khoản sử dụng và Chính sách bảo mật.';
    }

    setRegFieldErrors(nextFieldErrors);
    if (Object.keys(nextFieldErrors).length > 0) {
      return;
    }

    setRegLoading(true);
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: regName.trim(),
          email: cleanEmail,
          username: cleanUsername,
          password: regPassword,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        const msg = data?.error || 'Tạo tài khoản thất bại.';
        setRegError(msg);
        toast.error(msg);
        return;
      }

      toast.success('Tạo tài khoản thành công! Đang đăng nhập...');
      const signInRes = await signIn('credentials', {
        identifier: cleanUsername || cleanEmail,
        password: regPassword,
        redirect: false,
      });

      if (!signInRes || signInRes.error || signInRes.ok === false) {
        handleTabChange('login');
        setIdentifier(cleanUsername || cleanEmail);
      } else {
        router.push('/dashboard');
        router.refresh();
      }
    } catch {
      const msg = 'Lỗi kết nối khi tạo tài khoản.';
      setRegError(msg);
      toast.error(msg);
    } finally {
      setRegLoading(false);
    }
  };

  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="min-h-dvh flex flex-col justify-center bg-background relative overflow-hidden p-4 sm:p-6 focus:outline-none"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 bg-gradient-to-br from-primary/10 via-background to-indigo-500/10 dark:from-primary/10 dark:via-background dark:to-blue-950/30"
      />

      <div className="w-full max-w-5xl mx-auto">
        <div className="mb-4">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors rounded-lg px-2 py-1"
          >
            <ArrowLeft className="w-4 h-4" />
            Trang chủ
          </Link>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          {/* Left brand panel on desktop */}
          <div className="hidden lg:flex lg:col-span-6 flex-col space-y-6 pr-4">
            <div className="inline-flex items-center gap-3">
              <BrandLogo size={44} className="w-11 h-11" />
              <div>
                <p className="text-xl font-bold tracking-tight text-foreground">WebSchedule</p>
                <p className="text-xs text-muted-foreground">Trợ lý quản lý lịch học cá nhân</p>
              </div>
            </div>

            <h1 className="text-3xl font-extrabold tracking-tight leading-tight text-foreground">
              Tổ chức học kỳ gọn gàng, chủ động trước mọi kỳ thi và hạn nộp bài.
            </h1>

            <div className="space-y-3.5 text-sm text-muted-foreground">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-primary shrink-0 mt-0.5" />
                <span>
                  Thời khóa biểu trực quan theo tuần, tháng và danh sách, hỗ trợ đăng ký buổi học bù an toàn.
                </span>
              </div>
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-primary shrink-0 mt-0.5" />
                <span>
                  Ghi chú bài giảng, checklist ôn tập và đính kèm tài liệu ngay trên từng buổi học.
                </span>
              </div>
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-primary shrink-0 mt-0.5" />
                <span>
                  Cảnh báo sớm bài tập sắp quá hạn, nhắc giờ lên lớp và đồng bộ lịch dễ dàng.
                </span>
              </div>
            </div>
          </div>

          {/* Auth Card */}
          <div className="lg:col-span-6 w-full max-w-md mx-auto">
            <Card className="shadow-elevated border-border/90">
              <CardHeader className="text-center space-y-3 pb-4">
                <div className="flex justify-center lg:hidden">
                  <BrandLogo size={48} className="w-12 h-12" />
                </div>
                <div className="space-y-1">
                  <CardTitle className="text-2xl font-bold">
                    {tab === 'login' ? 'Chào mừng trở lại' : 'Tạo tài khoản mới'}
                  </CardTitle>
                  <CardDescription>
                    {tab === 'login'
                      ? 'Đăng nhập để tiếp tục quản lý lịch học của bạn'
                      : 'Khởi tạo không gian học tập cá nhân chỉ trong vài giây'}
                  </CardDescription>
                </div>
              </CardHeader>

              <CardContent>
                <Tabs
                  value={tab}
                  onValueChange={(v) => handleTabChange(v as 'login' | 'register')}
                >
                  <TabsList className="grid w-full grid-cols-2 mb-5">
                    <TabsTrigger value="login">
                      <LogIn className="w-4 h-4" />
                      Đăng nhập
                    </TabsTrigger>
                    <TabsTrigger value="register">
                      <UserPlus className="w-4 h-4" />
                      Tạo tài khoản
                    </TabsTrigger>
                  </TabsList>

                  <TabsContent value="login">
                    <form onSubmit={handleLogin} noValidate className="space-y-4">
                      {loginError && (
                        <div
                          role="alert"
                          className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                        >
                          {loginError}
                        </div>
                      )}
                      <div className="space-y-1.5">
                        <Label htmlFor="identifier">Email hoặc Tên đăng nhập</Label>
                        <Input
                          id="identifier"
                          type="text"
                          autoComplete="username"
                          placeholder="email@example.com hoặc ten_dang_nhap"
                          aria-invalid={Boolean(loginFieldErrors.identifier)}
                          aria-describedby={
                            loginFieldErrors.identifier ? 'login-identifier-error' : undefined
                          }
                          value={identifier}
                          onChange={(e) => {
                            setIdentifier(e.target.value);
                            if (loginError) setLoginError('');
                            if (loginFieldErrors.identifier) {
                              setLoginFieldErrors((prev) => ({ ...prev, identifier: undefined }));
                            }
                          }}
                        />
                        {loginFieldErrors.identifier && (
                          <p
                            id="login-identifier-error"
                            role="alert"
                            className="text-xs text-destructive"
                          >
                            {loginFieldErrors.identifier}
                          </p>
                        )}
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="password">Mật khẩu</Label>
                        <div className="relative">
                          <Input
                            id="password"
                            type={showPassword ? 'text' : 'password'}
                            autoComplete="current-password"
                            placeholder="Nhập mật khẩu"
                            className="pr-10"
                            aria-invalid={Boolean(loginFieldErrors.password)}
                            aria-describedby={
                              loginFieldErrors.password ? 'login-password-error' : undefined
                            }
                            value={password}
                            onChange={(e) => {
                              setPassword(e.target.value);
                              if (loginError) setLoginError('');
                              if (loginFieldErrors.password) {
                                setLoginFieldErrors((prev) => ({ ...prev, password: undefined }));
                              }
                            }}
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((prev) => !prev)}
                            aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                          >
                            {showPassword ? (
                              <EyeOff className="w-4 h-4" />
                            ) : (
                              <Eye className="w-4 h-4" />
                            )}
                          </button>
                        </div>
                        {loginFieldErrors.password && (
                          <p
                            id="login-password-error"
                            role="alert"
                            className="text-xs text-destructive"
                          >
                            {loginFieldErrors.password}
                          </p>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label
                          htmlFor="remember-me"
                          className="flex items-center gap-2 text-xs sm:text-sm text-muted-foreground cursor-pointer select-none"
                        >
                          <Checkbox
                            id="remember-me"
                            checked={rememberMe}
                            onCheckedChange={(checked) => setRememberMe(checked === true)}
                          />
                          <span>Ghi nhớ đăng nhập (30 ngày)</span>
                        </label>

                        <button
                          type="button"
                          onClick={() => {
                            setForgotEmail(EMAIL_RE.test(identifier.trim()) ? identifier.trim() : '');
                            setForgotFieldError('');
                            setForgotError('');
                            setForgotSuccess('');
                            setForgotOpen(true);
                          }}
                          className="text-xs sm:text-sm font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
                        >
                          Quên mật khẩu?
                        </button>
                      </div>
                      <Button type="submit" className="w-full" disabled={loading}>
                        {loading ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            Đang đăng nhập...
                          </>
                        ) : (
                          'Đăng nhập'
                        )}
                      </Button>
                    </form>
                  </TabsContent>

                  <TabsContent value="register">
                    <form onSubmit={handleRegister} noValidate className="space-y-3.5">
                      {regError && (
                        <div
                          role="alert"
                          className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                        >
                          {regError}
                        </div>
                      )}
                      <div className="space-y-1.5">
                        <Label htmlFor="reg-name">
                          Họ và tên <span className="text-destructive">*</span>
                        </Label>
                        <Input
                          id="reg-name"
                          autoComplete="name"
                          placeholder="VD: Đỗ Minh An"
                          aria-invalid={Boolean(regFieldErrors.name)}
                          aria-describedby={regFieldErrors.name ? 'reg-name-error' : undefined}
                          value={regName}
                          onChange={(e) => {
                            setRegName(e.target.value);
                            if (regError) setRegError('');
                            if (regFieldErrors.name) {
                              setRegFieldErrors((prev) => ({ ...prev, name: undefined }));
                            }
                          }}
                        />
                        {regFieldErrors.name && (
                          <p id="reg-name-error" role="alert" className="text-xs text-destructive">
                            {regFieldErrors.name}
                          </p>
                        )}
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="reg-username">
                          Tên đăng nhập <span className="text-destructive">*</span>
                        </Label>
                        <Input
                          id="reg-username"
                          type="text"
                          autoComplete="username"
                          placeholder="VD: MinhAn06 (3–30 ký tự)"
                          aria-invalid={Boolean(regFieldErrors.username)}
                          aria-describedby={
                            regFieldErrors.username ? 'reg-username-error' : 'reg-username-hint'
                          }
                          value={regUsername}
                          onChange={(e) => {
                            setRegUsername(e.target.value);
                            if (regError) setRegError('');
                            if (regFieldErrors.username) {
                              setRegFieldErrors((prev) => ({ ...prev, username: undefined }));
                            }
                          }}
                        />
                        {regFieldErrors.username ? (
                          <p
                            id="reg-username-error"
                            role="alert"
                            className="text-xs text-destructive"
                          >
                            {regFieldErrors.username}
                          </p>
                        ) : (
                          <p id="reg-username-hint" className="text-[11px] text-muted-foreground">
                            Chỉ gồm chữ cái (hoa, thường) và số, không có ký tự đặc biệt. Không thể thay đổi sau khi đăng ký.
                          </p>
                        )}
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="reg-email">
                          Email <span className="text-destructive">*</span>
                        </Label>
                        <Input
                          id="reg-email"
                          type="email"
                          autoComplete="email"
                          placeholder="VD: example@gmail.com"
                          aria-invalid={Boolean(regFieldErrors.email)}
                          aria-describedby={regFieldErrors.email ? 'reg-email-error' : undefined}
                          value={regEmail}
                          onChange={(e) => {
                            setRegEmail(e.target.value);
                            if (regError) setRegError('');
                            if (regFieldErrors.email) {
                              setRegFieldErrors((prev) => ({ ...prev, email: undefined }));
                            }
                          }}
                        />
                        {regFieldErrors.email && (
                          <p id="reg-email-error" role="alert" className="text-xs text-destructive">
                            {regFieldErrors.email}
                          </p>
                        )}
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="reg-password">
                          Mật khẩu <span className="text-destructive">*</span>
                        </Label>
                        <div className="relative">
                          <Input
                            id="reg-password"
                            type={showRegPassword ? 'text' : 'password'}
                            autoComplete="new-password"
                            placeholder="Tối thiểu 8 ký tự"
                            className="pr-10"
                            aria-invalid={Boolean(regFieldErrors.password)}
                            aria-describedby={
                              regFieldErrors.password ? 'reg-password-error' : undefined
                            }
                            value={regPassword}
                            onChange={(e) => {
                              setRegPassword(e.target.value);
                              if (regError) setRegError('');
                              if (regFieldErrors.password) {
                                setRegFieldErrors((prev) => ({ ...prev, password: undefined }));
                              }
                            }}
                          />
                          <button
                            type="button"
                            onClick={() => setShowRegPassword((prev) => !prev)}
                            aria-label={showRegPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                          >
                            {showRegPassword ? (
                              <EyeOff className="w-4 h-4" />
                            ) : (
                              <Eye className="w-4 h-4" />
                            )}
                          </button>
                        </div>
                        {regFieldErrors.password && (
                          <p
                            id="reg-password-error"
                            role="alert"
                            className="text-xs text-destructive"
                          >
                            {regFieldErrors.password}
                          </p>
                        )}
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="reg-confirm">
                          Nhập lại mật khẩu <span className="text-destructive">*</span>
                        </Label>
                        <div className="relative">
                          <Input
                            id="reg-confirm"
                            type={showRegConfirm ? 'text' : 'password'}
                            autoComplete="new-password"
                            placeholder="Nhập lại mật khẩu xác nhận"
                            className="pr-10"
                            aria-invalid={Boolean(regFieldErrors.confirm)}
                            aria-describedby={
                              regFieldErrors.confirm ? 'reg-confirm-error' : undefined
                            }
                            value={regConfirm}
                            onChange={(e) => {
                              setRegConfirm(e.target.value);
                              if (regError) setRegError('');
                              if (regFieldErrors.confirm) {
                                setRegFieldErrors((prev) => ({ ...prev, confirm: undefined }));
                              }
                            }}
                          />
                          <button
                            type="button"
                            onClick={() => setShowRegConfirm((prev) => !prev)}
                            aria-label={
                              showRegConfirm ? 'Ẩn mật khẩu xác nhận' : 'Hiện mật khẩu xác nhận'
                            }
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                          >
                            {showRegConfirm ? (
                              <EyeOff className="w-4 h-4" />
                            ) : (
                              <Eye className="w-4 h-4" />
                            )}
                          </button>
                        </div>
                        {regFieldErrors.confirm && (
                          <p
                            id="reg-confirm-error"
                            role="alert"
                            className="text-xs text-destructive"
                          >
                            {regFieldErrors.confirm}
                          </p>
                        )}
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor="reg-accept-terms"
                          className="flex items-start gap-2 text-xs text-muted-foreground cursor-pointer select-none leading-relaxed"
                        >
                          <Checkbox
                            id="reg-accept-terms"
                            className="mt-0.5"
                            checked={acceptTerms}
                            onCheckedChange={(checked) => {
                              setAcceptTerms(checked === true);
                              if (checked === true && regFieldErrors.terms) {
                                setRegFieldErrors((prev) => ({ ...prev, terms: undefined }));
                              }
                            }}
                          />
                          <span>
                            Tôi đồng ý với{' '}
                            <Link
                              href="/terms"
                              target="_blank"
                              className="text-primary font-medium hover:underline"
                            >
                              Điều khoản sử dụng
                            </Link>{' '}
                            và{' '}
                            <Link
                              href="/privacy"
                              target="_blank"
                              className="text-primary font-medium hover:underline"
                            >
                              Chính sách bảo mật
                            </Link>
                            .
                          </span>
                        </label>
                        {regFieldErrors.terms && (
                          <p role="alert" className="text-xs text-destructive">
                            {regFieldErrors.terms}
                          </p>
                        )}
                      </div>

                      <Button type="submit" className="w-full" disabled={regLoading}>
                        {regLoading ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            Đang tạo tài khoản...
                          </>
                        ) : (
                          'Tạo tài khoản & Bắt đầu'
                        )}
                      </Button>
                    </form>
                  </TabsContent>
                </Tabs>
              </CardContent>
            </Card>
          </div>
        </div>
      </div>

      {/* Forgot Password Dialog */}
      <Dialog open={forgotOpen} onOpenChange={setForgotOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <KeyRound className="w-5 h-5 text-primary" />
              Quên mật khẩu
            </DialogTitle>
            <DialogDescription>
              Nhập địa chỉ email đã đăng ký tài khoản. Chúng tôi sẽ gửi liên kết đặt lại mật khẩu có hiệu lực trong 30 phút.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleForgotSubmit} noValidate className="space-y-4">
            {forgotError && (
              <div
                role="alert"
                className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
              >
                {forgotError}
              </div>
            )}
            {forgotSuccess && (
              <div
                role="status"
                className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5 text-xs text-emerald-700 dark:text-emerald-300"
              >
                {forgotSuccess}
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="forgot-email">Email tài khoản</Label>
              <div className="relative">
                <Mail className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  id="forgot-email"
                  type="email"
                  autoComplete="email"
                  placeholder="example@gmail.com"
                  className="pl-9"
                  aria-invalid={Boolean(forgotFieldError)}
                  aria-describedby={forgotFieldError ? 'forgot-email-error' : undefined}
                  value={forgotEmail}
                  onChange={(e) => {
                    setForgotEmail(e.target.value);
                    if (forgotFieldError) setForgotFieldError('');
                    if (forgotError) setForgotError('');
                  }}
                />
              </div>
              {forgotFieldError && (
                <p id="forgot-email-error" role="alert" className="text-xs text-destructive">
                  {forgotFieldError}
                </p>
              )}
            </div>

            <DialogFooter className="gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setForgotOpen(false)}
                disabled={forgotLoading}
              >
                Đóng
              </Button>
              <Button type="submit" disabled={forgotLoading}>
                {forgotLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Đang gửi...
                  </>
                ) : (
                  'Gửi liên kết đặt lại'
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </main>
  );
}
