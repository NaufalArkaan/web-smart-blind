import React from "react";
import { MonitoringProvider } from "@/context/MonitoringContext";
import { ToastProvider } from "@/components/ui/ToastProvider";
import { AppShell } from "@/components/layout/AppShell";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <ToastProvider>
      <MonitoringProvider>
        <AppShell>{children}</AppShell>
      </MonitoringProvider>
    </ToastProvider>
  );
}
