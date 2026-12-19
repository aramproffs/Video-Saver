package com.videosaver.engine

import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import android.content.Context
import java.io.File
import java.io.FileOutputStream
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin

/**
 * Remove music on Android: runs the UVR-MDX-NET Voc_FT model (ONNX Runtime) over raw 44.1 kHz stereo float32
 * audio and writes the voices alone in the same format. The same steps as downloader/music-worker.js (desktop):
 * segments of 256 STFT frames (n_fft 7680, hop 1024, the lowest 3072 bins), each trimmed by n_fft/2 at both
 * ends, the voices scaled by the model's compensation. reset: the model is loaded again every 5 seconds of
 * audio (less memory, slower). The model ships as an asset and is copied to app storage once (a session opens
 * it from a file). One instance per run; cancel() stops it, also in the middle of a model run.
 */
class MusicRemover(private val context: Context) {
    @Volatile var cancelled = false
        private set
    private val runOptions = OrtSession.RunOptions()

    fun cancel() {
        cancelled = true
        try {
            runOptions.setTerminate(true)
        } catch (_: Exception) {} // the run already ended and closed it
    }

    private fun model(): File {
        val file = File(context.noBackupFilesDir, "models/$MODEL")
        if (!file.exists()) {
            file.parentFile?.mkdirs()
            val tmp = File(file.path + ".tmp")
            context.assets.open(MODEL).use { input -> FileOutputStream(tmp).use { input.copyTo(it, 1 shl 20) } }
            if (!tmp.renameTo(file)) throw IllegalStateException("Could not store the music remover model")
        }
        return file
    }

    /** onProgress(0..1) after each segment. Throws on failure; returns early when cancelled. */
    fun run(input: File, output: File, reset: Boolean, onProgress: (Double) -> Unit) {
        val path = model().path
        val env = OrtEnvironment.getEnvironment()
        val total = input.length() / 8 // stereo float32 frames
        val raw = ByteBuffer.allocate(CHUNK * 8).order(ByteOrder.LITTLE_ENDIAN)
        val outBuf = ByteBuffer.allocate(GEN * 8).order(ByteOrder.LITTLE_ENDIAN)
        val ch = arrayOf(DoubleArray(CHUNK), DoubleArray(CHUNK))
        val res = arrayOf(DoubleArray(CHUNK), DoubleArray(CHUNK))
        val spec = FloatArray(4 * DIM_F * DIM_T)
        val pred = FloatArray(4 * DIM_F * DIM_T)
        val shape = longArrayOf(1, 4, DIM_F.toLong(), DIM_T.toLong())
        var session: OrtSession? = null
        var loadedAt = 0L
        try {
            RandomAccessFile(input, "r").use { fin ->
                FileOutputStream(output).use { fout ->
                    var start = 0L
                    while (start < total && !cancelled) {
                        // The segment covers [start - TRIM, start - TRIM + CHUNK); outside the audio it is silence.
                        val from = start - TRIM
                        val first = max(0L, from)
                        val last = min(total, from + CHUNK)
                        java.util.Arrays.fill(raw.array(), 0)
                        fin.seek(first * 8)
                        fin.readFully(raw.array(), ((first - from) * 8).toInt(), ((last - first) * 8).toInt())
                        for (i in 0 until CHUNK) {
                            ch[0][i] = raw.getFloat(i * 8).toDouble()
                            ch[1][i] = raw.getFloat(i * 8 + 4).toDouble()
                        }
                        stft(ch, spec)
                        if (reset && start - loadedAt >= RESET_SECONDS * RATE) {
                            session?.close()
                            session = null
                        }
                        if (session == null) {
                            session = OrtSession.SessionOptions().use { env.createSession(path, it) }
                            loadedAt = start
                        }
                        val s = session!!
                        if (cancelled) break
                        OnnxTensor.createTensor(env, FloatBuffer.wrap(spec), shape).use { tensor ->
                            s.run(mapOf("input" to tensor), runOptions).use { r -> (r[0] as OnnxTensor).floatBuffer.get(pred) }
                        }
                        istft(pred, res)
                        val n = min(GEN.toLong(), total - start).toInt()
                        outBuf.clear()
                        for (i in 0 until n) {
                            outBuf.putFloat((res[0][TRIM + i] * COMPENSATE).coerceIn(-1.0, 1.0).toFloat())
                            outBuf.putFloat((res[1][TRIM + i] * COMPENSATE).coerceIn(-1.0, 1.0).toFloat())
                        }
                        fout.write(outBuf.array(), 0, n * 8)
                        start += GEN
                        onProgress(min(1.0, start.toDouble() / total))
                    }
                }
            }
        } catch (e: Exception) {
            if (!cancelled) throw e // a terminated run throws: that is the cancel
        } finally {
            session?.close()
            runOptions.close()
            if (cancelled) output.delete()
        }
    }

    private val fr = DoubleArray(N_FFT)
    private val fi = DoubleArray(N_FFT)
    private val bigR = DoubleArray(N_FFT)
    private val bigI = DoubleArray(N_FFT)
    private val yr = DoubleArray(N_FFT)
    private val yi = DoubleArray(N_FFT)
    private val padded = arrayOf(DoubleArray(CHUNK + N_FFT), DoubleArray(CHUNK + N_FFT))
    private val sum = arrayOf(DoubleArray(CHUNK + N_FFT), DoubleArray(CHUNK + N_FFT))

    // In place, radix 2, on yr/yi[off until off+512]. sign -1 forward, +1 inverse.
    private fun fft512(off: Int, sign: Double) {
        for (i in 0 until N2) {
            val j = REV[i]
            if (j > i) {
                var t = yr[off + i]; yr[off + i] = yr[off + j]; yr[off + j] = t
                t = yi[off + i]; yi[off + i] = yi[off + j]; yi[off + j] = t
            }
        }
        var size = 2
        while (size <= N2) {
            val half = size shr 1
            val step = N2 / size
            var s = 0
            while (s < N2) {
                for (k in 0 until half) {
                    val c = COS512[k * step]
                    val d = sign * SIN512[k * step]
                    val a = off + s + k
                    val b = a + half
                    val tr = yr[b] * c - yi[b] * d
                    val ti = yr[b] * d + yi[b] * c
                    yr[b] = yr[a] - tr; yi[b] = yi[a] - ti
                    yr[a] += tr; yi[a] += ti
                }
                s += size
            }
            size = size shl 1
        }
    }

    // x -> X, N_FFT = 15 x 512 points, unscaled: 15 FFTs of 512, twiddles, 512 DFTs of 15.
    private fun fft(xr: DoubleArray, xi: DoubleArray, outR: DoubleArray, outI: DoubleArray, sign: Double) {
        for (n1 in 0 until N1) {
            val off = n1 * N2
            for (n2 in 0 until N2) {
                yr[off + n2] = xr[n1 + N1 * n2]
                yi[off + n2] = xi[n1 + N1 * n2]
            }
            fft512(off, sign)
            for (k2 in 1 until N2) {
                val w = (n1 * k2) % N_FFT
                val c = COSN[w]
                val d = sign * SINN[w]
                val r = yr[off + k2]
                val i = yi[off + k2]
                yr[off + k2] = r * c - i * d
                yi[off + k2] = r * d + i * c
            }
        }
        for (k2 in 0 until N2) {
            for (k1 in 0 until N1) {
                var sr = 0.0
                var si = 0.0
                for (n1 in 0 until N1) {
                    val w = ((n1 * k1) % N1) * N2 // W_15 = W_7680^512
                    val c = COSN[w]
                    val d = sign * SINN[w]
                    val r = yr[n1 * N2 + k2]
                    val i = yi[n1 * N2 + k2]
                    sr += r * c - i * d
                    si += r * d + i * c
                }
                outR[k2 + N2 * k1] = sr
                outI[k2 + N2 * k1] = si
            }
        }
    }

    // Segment -> model input [1, 4, DIM_F, DIM_T]: left re/im, right re/im (both channels in one complex FFT,
    // split by symmetry; torch.stft's center=True pads by reflection).
    private fun stft(ch: Array<DoubleArray>, spec: FloatArray) {
        for (c in 0..1) {
            val x = ch[c]
            val p = padded[c]
            for (j in 0 until TRIM) {
                p[j] = x[TRIM - j]
                p[TRIM + CHUNK + j] = x[CHUNK - 2 - j]
            }
            System.arraycopy(x, 0, p, TRIM, CHUNK)
        }
        val plane = DIM_F * DIM_T
        for (t in 0 until DIM_T) {
            val o = t * HOP
            for (i in 0 until N_FFT) {
                fr[i] = padded[0][o + i] * WIN[i]
                fi[i] = padded[1][o + i] * WIN[i]
            }
            fft(fr, fi, bigR, bigI, -1.0)
            for (k in 0 until DIM_F) {
                val m = if (k == 0) 0 else N_FFT - k
                val at = k * DIM_T + t
                spec[at] = ((bigR[k] + bigR[m]) / 2).toFloat()
                spec[plane + at] = ((bigI[k] - bigI[m]) / 2).toFloat()
                spec[2 * plane + at] = ((bigI[k] + bigI[m]) / 2).toFloat()
                spec[3 * plane + at] = ((bigR[m] - bigR[k]) / 2).toFloat()
            }
        }
    }

    // Model output -> two channels of CHUNK samples (torch.istft: inverse FFT, window, overlap-add, / ENV).
    private fun istft(spec: FloatArray, out: Array<DoubleArray>) {
        sum[0].fill(0.0)
        sum[1].fill(0.0)
        val plane = DIM_F * DIM_T
        for (t in 0 until DIM_T) {
            fr.fill(0.0)
            fi.fill(0.0)
            for (k in 0 until DIM_F) {
                val at = k * DIM_T + t
                val lr = spec[at].toDouble()
                val rr = spec[2 * plane + at].toDouble()
                val li = if (k == 0) 0.0 else spec[plane + at].toDouble() // the inverse real FFT drops DC's imaginary part
                val ri = if (k == 0) 0.0 else spec[3 * plane + at].toDouble()
                fr[k] = lr - ri; fi[k] = li + rr
                if (k > 0) { fr[N_FFT - k] = lr + ri; fi[N_FFT - k] = rr - li }
            }
            fft(fr, fi, bigR, bigI, 1.0)
            val o = t * HOP
            for (i in 0 until N_FFT) {
                sum[0][o + i] += bigR[i] / N_FFT * WIN[i]
                sum[1][o + i] += bigI[i] / N_FFT * WIN[i]
            }
        }
        for (c in 0..1) for (i in 0 until CHUNK) out[c][i] = sum[c][TRIM + i] / ENV[TRIM + i]
    }

    companion object {
        const val MODEL = "UVR-MDX-NET-Voc_FT.onnx"
        private const val N_FFT = 7680
        private const val HOP = 1024
        private const val DIM_F = 3072
        private const val DIM_T = 256
        private const val TRIM = N_FFT / 2
        private const val CHUNK = HOP * (DIM_T - 1) // samples per segment
        private const val GEN = CHUNK - 2 * TRIM // new samples per segment
        private const val COMPENSATE = 1.021
        private const val RATE = 44100L
        private const val RESET_SECONDS = 5
        private const val N1 = 15
        private const val N2 = 512

        private val COS512 = DoubleArray(N2 / 2) { cos(2 * PI * it / N2) }
        private val SIN512 = DoubleArray(N2 / 2) { sin(2 * PI * it / N2) }
        private val REV = IntArray(N2) { Integer.reverse(it) ushr (32 - 9) }
        private val COSN = DoubleArray(N_FFT) { cos(2 * PI * it / N_FFT) }
        private val SINN = DoubleArray(N_FFT) { sin(2 * PI * it / N_FFT) }
        private val WIN = DoubleArray(N_FFT) { 0.5 - 0.5 * cos(2 * PI * it / N_FFT) } // periodic Hann
        private val ENV = DoubleArray(CHUNK + N_FFT).also { e -> for (t in 0 until DIM_T) for (i in 0 until N_FFT) e[t * HOP + i] += WIN[i] * WIN[i] }
    }
}
