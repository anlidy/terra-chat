import type { UserType } from "@/app/(auth)/auth";

type Entitlements = {
  maxMessagesPerHour: number;
  maxStoredDocuments?: number;
};

export const entitlementsByUserType: Record<UserType, Entitlements> = {
  guest: {
    maxMessagesPerHour: 60,
    maxStoredDocuments: 20,
  },
  regular: {
    maxMessagesPerHour: 1000,
  },
};
