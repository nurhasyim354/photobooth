import { CanActivate, ExecutionContext, Injectable } from "@nestjs/common";
import { BoothService } from "./booth.service";

@Injectable()
export class DeviceGuard implements CanActivate {
  constructor(private readonly booth: BoothService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    request.device = await this.booth.authenticate(request.headers.authorization);
    return true;
  }
}
