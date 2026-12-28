"use client";

import { ArrowLeft, Plug, UserRound } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const tabs = [
  { label: "个人设置", href: "/settings/general", icon: UserRound },
  { label: "模型服务", href: "/settings/providers", icon: Plug },
];

export default function SettingsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();

  return (
    <div className="mx-auto min-h-dvh w-full min-w-0 max-w-3xl bg-background px-5 pt-4 pb-12 sm:px-8 sm:pt-8">
      <header className="flex items-center justify-between gap-4">
        <h1 className="font-semibold text-2xl">设置</h1>
        <Link
          className="inline-flex min-h-11 items-center gap-2 rounded-md px-2 text-sm text-teal-800 hover:bg-accent focus-visible:outline-2 dark:text-teal-300"
          href="/"
          prefetch={false}
        >
          <ArrowLeft aria-hidden className="size-4" />
          返回聊天
        </Link>
      </header>
      <nav aria-label="设置" className="mt-4 flex gap-6 border-b">
        {tabs.map(({ label, href, icon: Icon }) => {
          const active = pathname === href;
          return (
            <Link
              aria-current={active ? "page" : undefined}
              className={cn(
                "-mb-px inline-flex min-h-11 items-center gap-2 border-b-2 px-1 font-medium text-sm transition-colors motion-reduce:transition-none",
                active
                  ? "border-current text-teal-800 dark:text-teal-300"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              )}
              href={href}
              key={href}
            >
              <Icon aria-hidden className="size-4" />
              {label}
            </Link>
          );
        })}
      </nav>
      <div className="mt-6 sm:mt-8">{children}</div>
    </div>
  );
}
