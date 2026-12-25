export async function acquireAdvisoryTransactionLock(tx, namespace, key) {
    await tx.$queryRaw`
        WITH acquired AS (
            SELECT pg_advisory_xact_lock(hashtext(${namespace}), hashtext(${key}))
        )
        SELECT 1 FROM acquired
    `;
}
