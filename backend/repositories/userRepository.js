import { pg } from "../config/database.js";

export const userRepository = {
  findByEmail: (email) => pg.user.findUnique({ where: { email } }),
  findByIdSafe: (id) =>
    pg.user.findUnique({
      where: { id },
      omit: { password: true, resetOtp: true, otpExpires: true },
    }),
  create: (data) => pg.user.create({ data }),
  updateById: (id, data) => pg.user.update({ where: { id }, data }),
  setOtp: (id, resetOtp, otpExpires) =>
    pg.user.update({
      where: { id },
      data: { resetOtp, otpExpires, isOtpVerified: false },
    }),
  verifyOtpAtomic: (id, otp) =>
    pg.user.updateMany({
      where: { id, resetOtp: otp, otpExpires: { gt: new Date() } },
      data: { isOtpVerified: true, resetOtp: null },
    }),
};
