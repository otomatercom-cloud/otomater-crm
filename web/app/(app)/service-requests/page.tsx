"use client";
import { RequestBoard } from "@/components/requests";
import { PageHeader } from "@/components/ui";

export default function Page() {
  return (<div><PageHeader title="Deployment Service Requests" /><RequestBoard /></div>);
}
