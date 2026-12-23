import { describe, expect, test } from 'vitest';
import { phoneOf, realBrowserHref } from './sourceLink';

const PAGE = 'https://www.mangacollec.com/collection';
const iphone = (os: string) => `Mozilla/5.0 (iPhone; CPU iPhone OS ${os} like Mac OS X) AppleWebKit/605.1.15`;

describe('sourceLink', () => {
  test('tells the phone from its user agent', () => {
    expect(phoneOf(iphone('18_6'))).toBe('iphone');
    expect(phoneOf('Mozilla/5.0 (Linux; Android 10; K) Chrome/143.0.0.0 Mobile')).toBe('android');
    expect(phoneOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/143.0.0.0')).toBeNull();
    // An iPad says it is a Mac: a Mac with a touch screen does not exist.
    expect(phoneOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5)).toBe('iphone');
    expect(phoneOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0)).toBeNull();
  });

  test('asks for Safari itself from iOS 17 on, where the address is known', () => {
    expect(realBrowserHref(PAGE, iphone('17_0'))).toBe('x-safari-https://www.mangacollec.com/collection');
    expect(realBrowserHref(PAGE, iphone('16_7'))).toBe(PAGE);
  });

  test('leaves the address alone anywhere else', () => {
    expect(realBrowserHref(PAGE, 'Mozilla/5.0 (Linux; Android 10; K)')).toBe(PAGE);
    expect(realBrowserHref(PAGE, 'Mozilla/5.0 (Windows NT 10.0)')).toBe(PAGE);
  });
});
