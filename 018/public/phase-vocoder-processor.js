class PhaseVocoderProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      {
        name: 'pitchShift',
        defaultValue: 0,
        minValue: -12,
        maxValue: 12,
        automationRate: 'k-rate',
      },
      {
        name: 'timeStretch',
        defaultValue: 1,
        minValue: 0.5,
        maxValue: 2,
        automationRate: 'k-rate',
      },
    ];
  }

  constructor() {
    super();

    this.fftSize = 1024;
    this.hopSize = 128;
    this.overlapFactor = this.fftSize / this.hopSize;

    this.inputBuffer = new Float32Array(this.fftSize * 4);
    this.outputBuffer = new Float32Array(this.fftSize * 16);

    this.inputPos = 0;
    this.outputPos = 0;
    this.samplesSinceLastFrame = 0;

    this.lastPhase = new Float32Array(this.fftSize / 2 + 1);
    this.outputPhase = new Float32Array(this.fftSize / 2 + 1);

    this.analysisWindow = new Float32Array(this.fftSize);
    this.synthesisWindow = new Float32Array(this.fftSize);
    this.createWindows();

    this.fftReal = new Float32Array(this.fftSize);
    this.fftImag = new Float32Array(this.fftSize);
    this.ifftReal = new Float32Array(this.fftSize);
    this.ifftImag = new Float32Array(this.fftSize);

    this.magnitudes = new Float32Array(this.fftSize / 2 + 1);
    this.frequencies = new Float32Array(this.fftSize / 2 + 1);

    this.newMagnitudes = new Float32Array(this.fftSize / 2 + 1);
    this.newFrequencies = new Float32Array(this.fftSize / 2 + 1);
    this.smoothedMagnitudes = new Float32Array(this.fftSize / 2 + 1);
    this.binCounts = new Float32Array(this.fftSize / 2 + 1);

    this.smoothedPitchFactor = 1;
    this.pitchSmoothing = 0.98;

    this.pi2 = 2 * Math.PI;
    this.omega = this.pi2 * this.hopSize / this.fftSize;

    this.fftBitReversed = this.precomputeBitReversal(this.fftSize);

    this.voiceThreshold = 0.01;
    this.isSilent = false;
    this.silenceCount = 0;
  }

  precomputeBitReversal(n) {
    const reversed = new Uint16Array(n);
    const bits = Math.log2(n);
    for (let i = 0; i < n; i++) {
      let r = 0;
      let x = i;
      for (let j = 0; j < bits; j++) {
        r = (r << 1) | (x & 1);
        x >>= 1;
      }
      reversed[i] = r;
    }
    return reversed;
  }

  createWindows() {
    const n = this.fftSize;
    const gain = 2 / this.overlapFactor;

    for (let i = 0; i < n; i++) {
      const w = 0.5 * (1 - Math.cos(this.pi2 * i / (n - 1)));
      this.analysisWindow[i] = w;
      this.synthesisWindow[i] = w * gain;
    }
  }

  fft(real, imag) {
    const n = real.length;
    const bitReversed = this.fftBitReversed;

    for (let i = 0; i < n; i++) {
      if (i < bitReversed[i]) {
        let temp = real[i];
        real[i] = real[bitReversed[i]];
        real[bitReversed[i]] = temp;
        temp = imag[i];
        imag[i] = imag[bitReversed[i]];
        imag[bitReversed[i]] = temp;
      }
    }

    for (let size = 2; size <= n; size <<= 1) {
      const halfSize = size >> 1;
      const angleStep = -this.pi2 / size;

      for (let i = 0; i < n; i += size) {
        let angle = 0;
        for (let j = i; j < i + halfSize; j++) {
          const cos = Math.cos(angle);
          const sin = Math.sin(angle);
          const k = j + halfSize;

          const tpreal = real[k] * cos - imag[k] * sin;
          const tpimag = real[k] * sin + imag[k] * cos;

          real[k] = real[j] - tpreal;
          imag[k] = imag[j] - tpimag;
          real[j] = real[j] + tpreal;
          imag[j] = imag[j] + tpimag;

          angle += angleStep;
        }
      }
    }
  }

  ifft(real, imag) {
    const n = real.length;
    this.fft(imag, real);
    const scale = 1 / n;
    for (let i = 0; i < n; i++) {
      real[i] *= scale;
      imag[i] *= scale;
    }
  }

  smoothMagnitudes(magnitudes, n2) {
    const smoothed = this.smoothedMagnitudes;
    const kernel = [0.15, 0.35, 0.35, 0.15];
    const kernelSize = kernel.length;
    const halfKernel = Math.floor(kernelSize / 2);

    for (let k = 0; k <= n2; k++) {
      let sum = 0;
      let weightSum = 0;

      for (let d = -halfKernel; d <= halfKernel; d++) {
        const idx = k + d;
        if (idx >= 0 && idx <= n2) {
          const w = kernel[d + halfKernel];
          sum += magnitudes[idx] * w;
          weightSum += w;
        }
      }

      smoothed[k] = sum / weightSum;
    }

    return smoothed;
  }

  processFrame(input, pitchFactor, timeStretch) {
    const n = this.fftSize;
    const n2 = n / 2;

    const fftReal = this.fftReal;
    const fftImag = this.fftImag;

    for (let i = 0; i < n; i++) {
      fftReal[i] = input[i] * this.analysisWindow[i];
      fftImag[i] = 0;
    }

    this.fft(fftReal, fftImag);

    const mag = this.magnitudes;
    const freq = this.frequencies;

    for (let k = 0; k <= n2; k++) {
      const re = fftReal[k];
      const im = fftImag[k];
      mag[k] = Math.sqrt(re * re + im * im);
      const phase = Math.atan2(im, re);

      const expectedPhase = k * this.omega;
      let deltaPhase = phase - this.lastPhase[k] - expectedPhase;
      deltaPhase = deltaPhase - this.pi2 * Math.round(deltaPhase / this.pi2);

      freq[k] = k + deltaPhase / this.omega;
      this.lastPhase[k] = phase;
    }

    const smoothMag = this.smoothMagnitudes(mag, n2);

    const newMag = this.newMagnitudes;
    const newFreq = this.newFrequencies;
    const binCount = this.binCounts;

    newMag.fill(0);
    newFreq.fill(0);
    binCount.fill(0);

    for (let k = 0; k <= n2; k++) {
      if (smoothMag[k] < 1e-6) continue;

      const newBin = k * pitchFactor;
      if (newBin < 0 || newBin > n2) continue;

      const binFloor = Math.floor(newBin);
      const binCeil = binFloor + 1;
      const frac = newBin - binFloor;

      if (binFloor >= 0 && binFloor <= n2) {
        newMag[binFloor] += smoothMag[k] * (1 - frac);
        newFreq[binFloor] += freq[k] * pitchFactor * (1 - frac);
        binCount[binFloor] += (1 - frac);
      }

      if (binCeil >= 0 && binCeil <= n2) {
        newMag[binCeil] += smoothMag[k] * frac;
        newFreq[binCeil] += freq[k] * pitchFactor * frac;
        binCount[binCeil] += frac;
      }
    }

    for (let k = 0; k <= n2; k++) {
      if (binCount[k] > 0) {
        newFreq[k] /= binCount[k];
      }
    }

    const ifftReal = this.ifftReal;
    const ifftImag = this.ifftImag;

    ifftReal.fill(0);
    ifftImag.fill(0);

    for (let k = 0; k <= n2; k++) {
      if (newMag[k] > 1e-6) {
        this.outputPhase[k] += newFreq[k] * this.omega;
        const p = this.outputPhase[k];

        ifftReal[k] = newMag[k] * Math.cos(p);
        ifftImag[k] = newMag[k] * Math.sin(p);

        if (k > 0 && k < n2) {
          ifftReal[n - k] = ifftReal[k];
          ifftImag[n - k] = -ifftImag[k];
        }
      }
    }

    this.ifft(ifftReal, ifftImag);

    const outputHop = Math.round(this.hopSize / timeStretch);
    const output = this.outputBuffer;

    for (let i = 0; i < n; i++) {
      const outIdx = this.outputPos + i;
      if (outIdx < output.length) {
        output[outIdx] += ifftReal[i] * this.synthesisWindow[i];
      }
    }

    return outputHop;
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0];
    const output = outputs[0];

    if (input.length === 0 || input[0].length === 0) {
      return true;
    }

    const pitchShift = parameters.pitchShift[0];
    const timeStretch = parameters.timeStretch[0];
    const targetPitchFactor = Math.pow(2, pitchShift / 12);

    this.smoothedPitchFactor =
      this.smoothedPitchFactor * this.pitchSmoothing +
      targetPitchFactor * (1 - this.pitchSmoothing);

    const inputL = input[0];
    const outputL = output[0];
    const outputR = output.length > 1 ? output[1] : output[0];

    const blockSize = inputL.length;

    let inputEnergy = 0;
    for (let i = 0; i < blockSize; i++) {
      inputEnergy += inputL[i] * inputL[i];
    }
    inputEnergy = Math.sqrt(inputEnergy / blockSize);

    this.isSilent = inputEnergy < this.voiceThreshold;

    const inputBuf = this.inputBuffer;
    for (let i = 0; i < blockSize; i++) {
      inputBuf[this.inputPos + i] = inputL[i];
    }
    this.inputPos += blockSize;
    this.samplesSinceLastFrame += blockSize;

    while (this.samplesSinceLastFrame >= this.hopSize && this.inputPos >= this.fftSize) {
      const frame = inputBuf.subarray(0, this.fftSize);

      const outputHop = this.processFrame(
        frame,
        this.smoothedPitchFactor,
        timeStretch
      );
      this.outputPos += outputHop;

      inputBuf.copyWithin(0, this.hopSize);
      this.inputPos -= this.hopSize;
      this.samplesSinceLastFrame -= this.hopSize;

      if (this.inputPos < inputBuf.length) {
        inputBuf.fill(0, this.inputPos);
      }
    }

    const outBuf = this.outputBuffer;
    const samplesToOutput = Math.min(blockSize, this.outputPos);

    if (samplesToOutput > 0) {
      if (this.isSilent) {
        this.silenceCount++;
        const fadeFactor = Math.max(0, 1 - this.silenceCount / 100);
        for (let i = 0; i < samplesToOutput; i++) {
          const sample = Math.max(-1, Math.min(1, outBuf[i] * fadeFactor));
          outputL[i] = sample;
          outputR[i] = sample;
        }
      } else {
        this.silenceCount = Math.max(0, this.silenceCount - 10);
        for (let i = 0; i < samplesToOutput; i++) {
          const sample = Math.max(-1, Math.min(1, outBuf[i]));
          outputL[i] = sample;
          outputR[i] = sample;
        }
      }

      outBuf.copyWithin(0, samplesToOutput);
      this.outputPos -= samplesToOutput;

      if (this.outputPos < outBuf.length) {
        outBuf.fill(0, this.outputPos);
      }
    }

    for (let i = samplesToOutput; i < blockSize; i++) {
      outputL[i] = 0;
      outputR[i] = 0;
    }

    return true;
  }
}

registerProcessor('phase-vocoder-processor', PhaseVocoderProcessor);
