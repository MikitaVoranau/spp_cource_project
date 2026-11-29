import { UserDTO } from './dto';

declare global {
  namespace Express {
    interface Request {
      user?: UserDTO;
    }
  }
}

export {};
