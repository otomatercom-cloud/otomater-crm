"use client";
import { PageHeader } from "@/components/ui";
import { TaskBoard } from "@/components/boards";

export default function Page() {
  return (<div><PageHeader title="Project Tasks" /><TaskBoard /></div>);
}
