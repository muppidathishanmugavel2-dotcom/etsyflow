import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { getValidGoogleAccessToken, listGoogleDriveFolders } from "@/lib/google/drive";
import { toErrorResponse } from "@/lib/errors";

export async function GET(request: NextRequest) {
  try {
    const user = await requireUser();
    const parentId = request.nextUrl.searchParams.get("parentId") || "root";
    const accessToken = await getValidGoogleAccessToken(user.id);
    const folders = await listGoogleDriveFolders(accessToken, parentId);
    return NextResponse.json({ folders });
  } catch (err) {
    const res = toErrorResponse(err);
    return NextResponse.json(res.body, { status: res.status });
  }
}
