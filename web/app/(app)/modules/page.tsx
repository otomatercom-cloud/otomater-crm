"use client";
import { PageHeader } from "@/components/ui";
import { ModuleBoard } from "@/components/boards";

export default function Page() {
  return (<div><PageHeader title="Project Modules" subtitle="Module-wise progress across projects" /><ModuleBoard /></div>);
}
