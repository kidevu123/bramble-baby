import { describe, expect, it } from 'vitest'
import { loginProblem } from './auth'

const FORM = '<form><input type="hidden" name="csrfmiddlewaretoken" value="abc"></form>'

describe('loginProblem', () => {
  it('blames the password only when Baby Buddy showed its form again', () => {
    expect(loginProblem(200, FORM)).toMatch(/^Wrong username or password\. Capital letters/)
    expect(loginProblem(200, '<html>Some proxy page</html>')).not.toMatch(/Wrong/)
    expect(loginProblem(502, FORM)).toMatch(/password may be fine/)
  })
  it('says it is locked after too many tries', () => {
    expect(loginProblem(429, FORM)).toMatch(/locked for an hour\. Even the right password/)
  })
})
