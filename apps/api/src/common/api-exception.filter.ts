import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus } from "@nestjs/common";

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse();
    if (exception instanceof HttpException) {
      const body = exception.getResponse();
      if (typeof body === "object" && body && "error" in body) {
        response.status(exception.getStatus()).json(body);
        return;
      }
      response.status(exception.getStatus()).json({
        error: { code: "VALIDATION", message: "Permintaan tidak valid", details: [] },
      });
      return;
    }
    console.error(exception);
    response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      error: { code: "INTERNAL", message: "Terjadi kesalahan", details: [] },
    });
  }
}
