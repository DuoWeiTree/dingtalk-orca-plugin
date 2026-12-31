// 从 zip 里取一个文件，在进程里做，不调外部命令。只按名字取，取出来的内容还给调用的人，不照包里写的路径落盘。
import { promisify } from 'node:util'
import { crc32, inflateRaw } from 'node:zlib'
import { forLog, m, Told } from './text'
/** 坏了的包：给人看的只有一句，哪里坏了写在 cause 里，只进日志。 */
const inflate = promisify(inflateRaw), broken = (why: unknown): Told => new Told(m('unzip.broken'), { cause: typeof why === 'string' ? new Error(why) : why })
/** 没有这个文件是空的；加了密、zip64、不认识的压缩方法、内容对不上，各说各的。 */
export async function fromZip(b: Buffer, want: (name: string) => boolean): Promise<{ name: string; body: Buffer } | null> {
  let end = b.length - 22; while (end >= 0 && !(b.readUInt32LE(end) === 0x06054b50 && end + 22 + b.readUInt16LE(end + 20) === b.length)) end-- // 目录的位置写在最后，后面可能还有一段说明
  if (end < 0) throw broken(forLog('找不到 zip 的目录'))
  const count = b.readUInt16LE(end + 10), start = b.readUInt32LE(end + 16); if (count === 0xffff || start === 0xffffffff) throw new Told(m('unzip.zip64'))
  for (let i = 0, at = start; i < count; i++) {
    if (at + 46 > end || b.readUInt32LE(at) !== 0x02014b50) throw broken(forLog(`zip 的目录第 ${i + 1} 条不对`))
    const n = b.readUInt16LE(at + 28), name = b.toString('utf8', at + 46, at + 46 + n), [flags, method, crc, packed, size, from] = [b.readUInt16LE(at + 8), b.readUInt16LE(at + 10), b.readUInt32LE(at + 16), b.readUInt32LE(at + 20), b.readUInt32LE(at + 24), b.readUInt32LE(at + 42)]
    at += 46 + n + b.readUInt16LE(at + 30) + b.readUInt16LE(at + 32); if (!want(name)) continue
    if (flags & 1) throw new Told(m('unzip.encrypted'))
    if ([packed, size, from].includes(0xffffffff)) throw new Told(m('unzip.zip64'))
    if (method !== 0 && method !== 8) throw new Told(m('unzip.method', { method }))
    if (from + 30 > start || b.readUInt32LE(from) !== 0x04034b50) throw broken(forLog(`${name} 的开头不对`))
    const data = from + 30 + b.readUInt16LE(from + 26) + b.readUInt16LE(from + 28); if (data + packed > start) throw broken(forLog(`${name} 少了一截`))
    const raw = b.subarray(data, data + packed), body = method === 0 ? raw : await inflate(raw, { maxOutputLength: Math.max(1, size) }).catch((e: unknown) => { throw broken(e) }) // 解出来比写的大就停，不会一直占内存
    if (body.length !== size || crc32(body) !== crc) throw broken(forLog(`${name} 解出 ${body.length} 字节，应当是 ${size} 字节${body.length === size ? '，校验值不对' : ''}`))
    return { name, body }
  }
  return null
}
