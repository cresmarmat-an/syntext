// Size in bytes of text saved as UTF-8, without building the encoded string.
export function utf8ByteLength(chunks: Iterable<string>): number {
    let bytes = 0;
    for (const chunk of chunks) {
        for (let index = 0; index < chunk.length; index++) {
            const code = chunk.charCodeAt(index);
            if (code < 0x80) {
                bytes += 1;
            } else if (code < 0x800) {
                bytes += 2;
            } else if (code >= 0xd800 && code <= 0xdbff) {
                // A surrogate pair is one 4-byte code point; the low half adds nothing.
                bytes += 4;
            } else if (code < 0xdc00 || code > 0xdfff) {
                bytes += 3;
            }
        }
    }
    return bytes;
}
