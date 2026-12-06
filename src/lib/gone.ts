import { NextResponse } from "next/server";

export function gone() {
  return NextResponse.json(
    { error: "המשחק הסתיים" },
    { status: 410, headers: { "cache-control": "no-store" } },
  );
}
