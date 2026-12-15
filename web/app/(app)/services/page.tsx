"use client";
import { PageHeader } from "@/components/ui";
import { ServiceBoard } from "@/components/services";

export default function Page() {
  return (
    <div>
      <PageHeader title="Services & Renewals" subtitle="VPS, domains, SSL and other external services with expiry dates and renewal amounts" />
      <ServiceBoard />
    </div>
  );
}
