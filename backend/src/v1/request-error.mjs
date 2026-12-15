/** HTTP 错误只返回业务定义的公开信息。 */
export class RequestError extends Error {
  constructor(statusCode, code, message, details = {}) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}
