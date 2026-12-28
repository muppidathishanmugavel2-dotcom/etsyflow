import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { processQueueWorkers } from "@/lib/queues/worker";
import { QUEUE_NAMES, type QueueName } from "@/lib/queues/pgmq";
import { toErrorResponse } from "@/lib/errors";

export async function POST(request: NextRequest) {
  try {
    await requireUser();
    const body = (await request.json().catch(() => ({}))) as {
      queues?: QueueName[];
    };

    const validQueues = (body.queues ?? [...QUEUE_NAMES]).filter((q) =>
      (QUEUE_NAMES as readonly string[]).includes(q)
    );

    const result = await processQueueWorkers(validQueues.length > 0 ? validQueues : [...QUEUE_NAMES]);
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    const res = toErrorResponse(err);
    return NextResponse.json(res.body, { status: res.status });
  }
}
