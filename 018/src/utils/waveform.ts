export function computeWaveformPeaks(
  audioBuffer: AudioBuffer,
  samplesPerPixel: number = 1000
): number[] {
  const channelData = audioBuffer.getChannelData(0);
  const totalSamples = channelData.length;
  const numPeaks = Math.ceil(totalSamples / samplesPerPixel);
  const peaks: number[] = new Array(numPeaks);

  for (let i = 0; i < numPeaks; i++) {
    const start = i * samplesPerPixel;
    const end = Math.min(start + samplesPerPixel, totalSamples);
    let max = 0;

    for (let j = start; j < end; j++) {
      const absSample = Math.abs(channelData[j]);
      if (absSample > max) {
        max = absSample;
      }
    }

    peaks[i] = max;
  }

  return peaks;
}

export function computeWaveformPeaksForWidth(
  audioBuffer: AudioBuffer,
  width: number
): number[] {
  const channelData = audioBuffer.getChannelData(0);
  const totalSamples = channelData.length;
  const samplesPerPixel = Math.ceil(totalSamples / width);
  const peaks: number[] = new Array(width);

  for (let i = 0; i < width; i++) {
    const start = i * samplesPerPixel;
    const end = Math.min(start + samplesPerPixel, totalSamples);
    let max = 0;
    let min = 0;

    for (let j = start; j < end; j++) {
      const sample = channelData[j];
      if (sample > max) max = sample;
      if (sample < min) min = sample;
    }

    peaks[i] = Math.max(Math.abs(max), Math.abs(min));
  }

  return peaks;
}

export function formatTime(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const ms = Math.floor((seconds % 1) * 100);
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}.${ms.toString().padStart(2, '0')}`;
}
