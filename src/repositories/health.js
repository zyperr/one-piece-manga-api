// Health check of the JSON data source: the document must be readable and have its Chapters.
export function createJsonHealthCheck(store) {
    return async () => {
        const data = await store.read();
        if (!data?.Chapters) throw new Error("data file has no Chapters");
    };
}
