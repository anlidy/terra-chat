import Form from "next/form";

import { Input } from "./ui/input";
import { Label } from "./ui/label";

export function AuthForm({
  action,
  children,
  defaultEmail = "",
  isRegister = false,
}: {
  action: NonNullable<
    string | ((formData: FormData) => void | Promise<void>) | undefined
  >;
  children: React.ReactNode;
  defaultEmail?: string;
  isRegister?: boolean;
}) {
  return (
    <Form
      action={action}
      className="flex flex-col gap-4 px-6 sm:px-16 [&>button]:min-h-11"
    >
      <div className="flex flex-col gap-2">
        <Label className="font-medium text-foreground" htmlFor="email">
          邮箱
        </Label>

        <Input
          autoComplete="email"
          autoFocus
          className="min-h-11 bg-background text-base md:text-sm"
          defaultValue={defaultEmail}
          id="email"
          name="email"
          placeholder="you@example.com"
          required
          type="email"
        />
      </div>

      <div className="flex flex-col gap-2">
        <Label className="font-medium text-foreground" htmlFor="password">
          密码
        </Label>

        <Input
          autoComplete={isRegister ? "new-password" : "current-password"}
          className="min-h-11 bg-background text-base md:text-sm"
          id="password"
          minLength={6}
          name="password"
          required
          type="password"
        />
      </div>

      {children}
    </Form>
  );
}
