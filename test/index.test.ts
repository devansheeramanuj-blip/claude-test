
import { describe, it, expect, vi } from "vitest";
import { process_stream, call_with_retry, sampleEvents } from "../src/index";

describe("process_stream", () => {
    it("processes text and fragmented tool JSON", () => {
        expect(process_stream(sampleEvents)).toEqual({
            text: "Let me look that up.",
            tool_calls: [{
                id: "toolu_55263",
                name: "get_invoice",
                input: { invoice_id: "INV-765" },
            }],
            stop_reason: "tool_use",
            output_tokens: 31,
        });
    });

    it("throws an error containing the error type", () => {
        expect(() => process_stream([
            { type: "error", error: { type: "overloaded_error" } },
        ])).toThrow("overloaded_error");
    });
});

describe("call_with_retry", () => {
    it("retries twice after 500 and then succeeds", async () => {
        const client = {
            create: vi.fn()
                .mockRejectedValueOnce({ status: 500 })
                .mockRejectedValueOnce({ status: 500 })
                .mockResolvedValue({ success: true }),
        };

        const wait = vi.fn().mockResolvedValue(undefined);

        const result = await call_with_retry(client, {}, 3, wait);

        expect(result).toEqual({ success: true });
        expect(client.create).toHaveBeenCalledTimes(3);
        expect(wait).toHaveBeenCalledTimes(2);
    });

    it("does not retry 401", async () => {
        const client = {
            create: vi.fn().mockRejectedValue({ status: 401 }),
        };

        await expect(
            call_with_retry(client, {}, 3, vi.fn())
        ).rejects.toMatchObject({ status: 401 });

        expect(client.create).toHaveBeenCalledTimes(1);
    });

    it.each([429, 500, 529])("retries status %i", async (status) => {
        const client = {
            create: vi.fn()
                .mockRejectedValueOnce({ status })
                .mockResolvedValue("success"),
        };

        const result = await call_with_retry(
            client, {}, 3, vi.fn().mockResolvedValue(undefined)
        );

        expect(result).toBe("success");
        expect(client.create).toHaveBeenCalledTimes(2);
    });

    it.each([400, 401, 413])("does not retry status %i", async (status) => {
        const client = {
            create: vi.fn().mockRejectedValue({ status }),
        };

        await expect(
            call_with_retry(client, {}, 3, vi.fn())
        ).rejects.toMatchObject({ status });

        expect(client.create).toHaveBeenCalledTimes(1);
    });

    it("uses retry_after when provided", async () => {
        const client = {
            create: vi.fn()
                .mockRejectedValueOnce({ status: 429, retry_after: 2 })
                .mockResolvedValue("success"),
        };

        const wait = vi.fn().mockResolvedValue(undefined);

        await call_with_retry(client, {}, 3, wait);

        expect(wait).toHaveBeenCalledWith(2000);
    });
});
