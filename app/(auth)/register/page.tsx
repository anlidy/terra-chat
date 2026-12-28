"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { useActionState, useEffect, useState } from "react";
import { AuthForm } from "@/components/auth-form";
import { SubmitButton } from "@/components/submit-button";
import { TerraMark } from "@/components/terra-mark";
import { toast } from "@/components/toast";
import { type RegisterActionState, register } from "../actions";

export default function Page() {
  const router = useRouter();

  const [email, setEmail] = useState("");
  const [isSuccessful, setIsSuccessful] = useState(false);

  const [state, formAction] = useActionState<RegisterActionState, FormData>(
    register,
    {
      status: "idle",
    }
  );

  const { update: updateSession } = useSession();

  // biome-ignore lint/correctness/useExhaustiveDependencies: router and updateSession are stable refs
  useEffect(() => {
    if (state.status === "user_exists") {
      toast({ type: "error", description: "这个邮箱已注册，请直接登录。" });
    } else if (state.status === "failed") {
      toast({ type: "error", description: "注册失败，请稍后重试。" });
    } else if (state.status === "invalid_data") {
      toast({
        type: "error",
        description: "请输入有效的邮箱和至少 6 个字符的密码。",
      });
    } else if (state.status === "success") {
      toast({ type: "success", description: "账号已创建" });

      setIsSuccessful(true);
      updateSession();
      router.refresh();
    }
  }, [state.status]);

  const handleSubmit = (formData: FormData) => {
    setEmail(formData.get("email") as string);
    formAction(formData);
  };

  return (
    <div className="flex min-h-dvh w-full items-start justify-center bg-background py-12 md:items-center">
      <div className="flex w-full max-w-md flex-col gap-7">
        <div className="flex flex-col items-center justify-center gap-2 px-4 text-center sm:px-16">
          <TerraMark className="mb-2 size-8 text-teal-800 dark:text-teal-300" />
          <h1 className="font-semibold text-xl">注册 Terra Chat</h1>
          <p className="text-muted-foreground text-sm">
            使用邮箱注册，密码至少 6 个字符。
          </p>
        </div>
        <AuthForm action={handleSubmit} defaultEmail={email} isRegister>
          <SubmitButton isSuccessful={isSuccessful}>注册</SubmitButton>
          <p className="mt-1 text-center text-muted-foreground text-sm">
            已有账号？
            <Link
              className="inline-flex min-h-11 items-center px-1 font-medium text-teal-800 underline-offset-4 hover:underline dark:text-teal-300"
              href="/login"
            >
              登录
            </Link>
          </p>
        </AuthForm>
      </div>
    </div>
  );
}
