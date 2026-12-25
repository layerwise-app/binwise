/**
 * Reads, and changes that carry a request ID, are safe to send again after a
 * dropped connection. A test keeps this in line with the methods themselves.
 */
const safe = /^(stock\.|places\.(plan|bin|locate)$|items\.(list|find|get|ids)$|orders\.(list|get|reorder|receive)$|counts\.(list|get|enter|addLine|post)$|suppliers\.list$|workspace\.(overview|settings|filters)$)/;

export const isRepeatable = (name: string) => safe.test(name);
