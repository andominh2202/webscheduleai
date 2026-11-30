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
  Loader2,
  LogIn,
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { toast } from '@/components/ui/toast';
import { USERNAME_INVALID_MSG, USERNAME_REGEX } from '@/lib/validations';

export default function LoginPage() {
  const router = useRouter();
  const [tab, setTab] = useState<'login' | 'register'>('login');

  // Login state
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);

  // Register state
  const [regName, setRegName] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirm, setRegConfirm] = useState('');
  const [regError, setRegError] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [regLoading, setRegLoading] = useState(false);

  // Sync ?tab=register and restore remembered identifier
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('tab') === 'register') {
        setTab('register');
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

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    const trimmedId = identifier.trim();
    if (!trimmedId || !password) {
      const msg = 'Vui lòng nhập đầy đủ Email hoặc Tên đăng nhập và Mật khẩu.';
      setLoginError(msg);
      toast.error(msg);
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

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegError('');
    if (regName.trim().length < 2) {
      const msg = 'Vui lòng nhập họ và tên (tối thiểu 2 ký tự).';
      setRegError(msg);
      toast.error(msg);
      return;
    }
    const cleanUsername = regUsername.trim().toLowerCase();
    if (!cleanUsername) {
      const msg = 'Vui lòng nhập tên đăng nhập (3–30 ký tự).';
      setRegError(msg);
      toast.error(msg);
      return;
    }
    if (cleanUsername.includes('@') || !USERNAME_REGEX.test(cleanUsername)) {
      setRegError(USERNAME_INVALID_MSG);
      toast.error(USERNAME_INVALID_MSG);
      return;
    }
    if (!regEmail.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(regEmail.trim())) {
      const msg = 'Vui lòng nhập email hợp lệ.';
      setRegError(msg);
      toast.error(msg);
      return;
    }
    if (regPassword.length < 6) {
      const msg = 'Mật khẩu phải có ít nhất 6 ký tự.';
      setRegError(msg);
      toast.error(msg);
      return;
    }
    if (regPassword !== regConfirm) {
      const msg = 'Mật khẩu xác nhận không khớp.';
      setRegError(msg);
      toast.error(msg);
      return;
    }

    setRegLoading(true);
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: regName.trim(),
          email: regEmail.trim(),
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
        identifier: cleanUsername || regEmail.trim(),
        password: regPassword,
        redirect: false,
      });

      if (!signInRes || signInRes.error || signInRes.ok === false) {
        setTab('login');
        setIdentifier(cleanUsername || regEmail.trim());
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
                <Tabs value={tab} onValueChange={(v) => setTab(v as 'login' | 'register')}>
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
                    <form onSubmit={handleLogin} className="space-y-4">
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
                          value={identifier}
                          onChange={(e) => {
                            setIdentifier(e.target.value);
                            if (loginError) setLoginError('');
                          }}
                          required
                        />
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
                            value={password}
                            onChange={(e) => {
                              setPassword(e.target.value);
                              if (loginError) setLoginError('');
                            }}
                            required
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
                      </div>
                      <div className="flex items-center justify-between">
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
                    <form onSubmit={handleRegister} className="space-y-3.5">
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
                          value={regName}
                          onChange={(e) => {
                            setRegName(e.target.value);
                            if (regError) setRegError('');
                          }}
                          required
                        />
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
                          value={regUsername}
                          onChange={(e) => {
                            setRegUsername(e.target.value);
                            if (regError) setRegError('');
                          }}
                          required
                        />
                        <p className="text-[11px] text-muted-foreground">
                          Chỉ gồm chữ cái (hoa, thường) và số, không có ký tự đặc biệt. Không thể thay đổi sau khi đăng ký.
                        </p>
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
                          value={regEmail}
                          onChange={(e) => {
                            setRegEmail(e.target.value);
                            if (regError) setRegError('');
                          }}
                          required
                        />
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
                            placeholder="Tối thiểu 6 ký tự"
                            className="pr-10"
                            value={regPassword}
                            onChange={(e) => setRegPassword(e.target.value)}
                            required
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
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="reg-confirm">
                          Nhập lại mật khẩu <span className="text-destructive">*</span>
                        </Label>
                        <Input
                          id="reg-confirm"
                          type={showRegPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          placeholder="Nhập lại mật khẩu xác nhận"
                          value={regConfirm}
                          onChange={(e) => setRegConfirm(e.target.value)}
                          required
                        />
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
    </main>
  );
}
