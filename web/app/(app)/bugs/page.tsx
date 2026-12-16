"use client";
import { BugBoard } from "@/components/bugs";
import { PageHeader } from "@/components/ui";

export default function Page() {
  return (<div><PageHeader title="QC Bugs & Issues" /><BugBoard /></div>);
}
