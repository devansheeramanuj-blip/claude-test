
type Event = {
    type: string;
    index?: number;
    content_block?: {
        type: string;
        id?: string;
        name?: string;
    };
    delta?: {
        type?: string;
        text?: string;
        partial_json?: string;
        stop_reason?: string | null;
    };
    usage?: { output_tokens?: number };
    error?: { type?: string };
};

export function process_stream(events: Event[]) {
    let text = "";
    let stop_reason: string | null = null;
    let output_tokens = 0;
    const tool_calls: any[] = [];

    const blocks = new Map<number, any>();

    for (const event of events) {
        if (event.type === "ping") continue;

        if (event.type === "error") {
            throw new Error(`Stream error: ${event.error?.type ?? "unknown"}`);
        }

        if (event.type === "content_block_start") {
            blocks.set(event.index!, {
                ...event.content_block,
                json: "",
            });
        }

        if (event.type === "content_block_delta") {
            const block = blocks.get(event.index!);

            if (event.delta?.type === "text_delta") {
                text += event.delta.text ?? "";
            }

            if (event.delta?.type === "input_json_delta" && block) {
                block.json += event.delta.partial_json ?? "";
            }
        }

        if (event.type === "content_block_stop") {
            const block = blocks.get(event.index!);

            if (block?.type === "tool_use") {
                tool_calls.push({
                    id: block.id,
                    name: block.name,
                    input: JSON.parse(block.json || "{}"),
                });
            }

            blocks.delete(event.index!);
        }

        if (event.type === "message_delta") {
            stop_reason = event.delta?.stop_reason ?? null;
            output_tokens = event.usage?.output_tokens ?? 0;
        }
    }

    return { text, tool_calls, stop_reason, output_tokens };
}

type Client = {
    create: (request: any) => Promise<any>;
};

export async function call_with_retry(
    client: Client,
    request: any,
    max_retries = 3,
    wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
) {
    let retries = 0;

    while (true) {
        try {
            return await client.create(request);
        } catch (error: any) {
            const status = error.status;

            if (![429, 500, 529].includes(status) || retries >= max_retries) {
                throw error;
            }

            const delay = error.retry_after != null
                ? Number(error.retry_after) * 1000
                : 500 * 2 ** retries + Math.random() * 250;

            await wait(delay);
            retries++;
        }
    }
}

// Supplied sample events
export const sampleEvents: Event[] = [
    { type: "message_start" },
    { type: "content_block_start", index: 0, content_block: { type: "text" } },
    { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Let me look " } },
    { type: "ping" },
    { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "that up." } },
    { type: "content_block_stop", index: 0 },
    { type: "content_block_start", index: 1, content_block: { type: "tool_use", id: "toolu_55263", name: "get_invoice" } },
    { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: '{"invo' } },
    { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: 'ice_id": "INV-765"}' } },
    { type: "content_block_stop", index: 1 },
    { type: "message_delta", delta: { stop_reason: "tool_use" }, usage: { output_tokens: 31 } },
    { type: "message_stop" },
];

if (process.env.RUN_DEMO === "true") {
    console.log("Stream output:");
    console.log(JSON.stringify(process_stream(sampleEvents), null, 2));
}
