export class LWWRegister<T> {
  private value: T;
  private timestamp: number;

  constructor(initialValue: T, initialTimestamp: number = 0) {
    this.value = initialValue;
    this.timestamp = initialTimestamp;
  }

  setValue(value: T, timestamp: number): boolean {
    if (timestamp >= this.timestamp) {
      this.value = value;
      this.timestamp = timestamp;
      return true;
    }
    return false;
  }

  getValue(): T {
    return this.value;
  }

  getTimestamp(): number {
    return this.timestamp;
  }

  serialize(): { value: T; timestamp: number } {
    return {
      value: this.value,
      timestamp: this.timestamp,
    };
  }

  static deserialize<T>(data: { value: T; timestamp: number }): LWWRegister<T> {
    return new LWWRegister<T>(data.value, data.timestamp);
  }
}
