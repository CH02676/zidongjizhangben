import { Vibration } from 'react-native';
import { tapFeedback } from '../src/lib/haptics';

describe('触感反馈', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('触发 10ms 短震动', () => {
    const spy = jest.spyOn(Vibration, 'vibrate').mockImplementation(() => {});
    tapFeedback();
    expect(spy).toHaveBeenCalledWith(10);
  });

  it('震动不可用时静默忽略，不抛异常', () => {
    jest.spyOn(Vibration, 'vibrate').mockImplementation(() => { throw new Error('no vibrator'); });
    expect(() => tapFeedback()).not.toThrow();
  });
});
