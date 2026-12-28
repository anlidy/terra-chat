"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { useActionState, useEffect, useState } from "react";

import { AuthForm } from "@/components/auth-form";
import { SubmitButton } from "@/components/submit-button";
import { TerraMark } from "@/components/terra-mark";
import { toast } from "@/components/toast";
import { type LoginActionState, login } from "../actions";

export default function Page() {
  const router = useRouter();

  const [email, setEmail] = useState("");
  const [isSuccessful, setIsSuccessful] = useState(false);

  const [state, formAction] = useActionState<LoginActionState, FormData>(
    login,
    {
      status: "idle",
    }
  );

  const { update: updateSession } = useSession();

  // biome-ignore lint/correctness/useExhaustiveDependencies: router and updateSession are stable refs
  useEffect(() => {
    if (state.status === "failed") {
      toast({
        type: "error",
        description: "登录失败，请检查邮箱和密码。",
      });
    } else if (state.status === "invalid_data") {
      toast({
        type: "error",
        description: "请输入有效的邮箱和至少 6 个字符的密码。",
      });
    } else if (state.status === "success") {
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
          <h1 className="font-semibold text-xl">登录 Terra Chat</h1>
          <p className="text-muted-foreground text-sm">
            使用注册时的邮箱和密码登录。
          </p>
        </div>
        <AuthForm action={handleSubmit} defaultEmail={email}>
          <SubmitButton isSuccessful={isSuccessful}>登录</SubmitButton>
          <p className="mt-1 text-center text-muted-foreground text-sm">
            还没有账号？
            <Link
              className="inline-flex min-h-11 items-center px-1 font-medium text-teal-800 underline-offset-4 hover:underline dark:text-teal-300"
              href="/register"
            >
              注册
            </Link>
          </p>
        </AuthForm>
      </div>
    </div>
  );
}
