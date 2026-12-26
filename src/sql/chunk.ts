export interface ChunkLimits<T> {
    maxItems: number;
    maxBytes?: number;
    sizeOf?: (item: T) => number;
}

/** An item larger than `maxBytes` still gets a chunk of its own. */
export const chunk = <T>(items: readonly T[], { maxItems, maxBytes = Infinity, sizeOf }: ChunkLimits<T>): T[][] => {
    const limit = Math.max(1, Math.floor(maxItems));
    const chunks: T[][] = [];
    let current: T[] = [];
    let bytes = 0;

    for (const item of items) {
        const size = sizeOf ? sizeOf(item) : 0;
        if (current.length > 0 && (current.length >= limit || bytes + size > maxBytes)) {
            chunks.push(current);
            current = [];
            bytes = 0;
        }
        current.push(item);
        bytes += size;
    }

    if (current.length > 0) {
        chunks.push(current);
    }
    return chunks;
};
