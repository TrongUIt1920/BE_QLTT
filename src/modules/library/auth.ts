import {randomBytes,createHash} from 'node:crypto';
import type {Static} from '@sinclair/typebox';
import type {NhanVien} from '../../generated/prisma/client.js';
import { AppError } from '../../shared/errors.js';
import {type Db,ymd,invalid,conflict,found,notFuture,checkLength} from './common.js';
import type {Staff,staffInput,login} from './schema.js';
import {hashPassword,verifyPassword} from './password.js';

export function profile(n:NhanVien):Staff {
  if(n.role!=='ADMIN'&&n.role!=='NHANVIEN') throw new Error('Invalid staff role');
  return {id:n.maNhanVien,name:n.hoTen,gender:n.gioiTinh==='Nam'?'Nam':'Nữ',started:ymd(n.ngayVaoLam),
    phone:n.soDienThoai,username:n.tenDangNhap,role:n.role,hasAccount:!!n.matKhau};
}

const digest=(token:string)=>createHash('sha256').update(token).digest('hex');
function unauthorized():never { throw new AppError('UNAUTHORIZED','Phiên đăng nhập không hợp lệ hoặc đã hết hạn.'); }
export async function authenticate(db:Db,header:string|undefined){
  const token=header?.match(/^Bearer ([A-Za-z0-9_-]{43})$/i)?.[1];
  if(!token) unauthorized();
  const tokenHash=digest(token);
  const session=await db.staffSession.findUnique({where:{tokenHash},include:{staff:true}});
  if(!session||session.expiresAt<=new Date()||!session.staff.matKhau) unauthorized();
  return {tokenHash,staff:profile(session.staff)};
}

export async function signIn(db:Db,input:Static<typeof login>){
  const employee=await db.nhanVien.findUnique({where:{tenDangNhap:input.username.toLowerCase()}});
  if(!await verifyPassword(input.password,employee?.matKhau)||!employee)
    throw new AppError('UNAUTHORIZED','Sai tên đăng nhập hoặc mật khẩu.');
  const accessToken=randomBytes(32).toString('base64url');
  const expiresAt=new Date(Date.now()+8*60*60*1000);
  await db.staffSession.deleteMany({where:{expiresAt:{lte:new Date()}}});
  return db.$transaction(async tx=>{
    const current=await tx.nhanVien.findUnique({where:{maNhanVien:employee.maNhanVien}});
    if(!current||current.matKhau!==employee.matKhau||current.tenDangNhap!==employee.tenDangNhap) unauthorized();
    await tx.staffSession.create({data:{staffId:current.maNhanVien,tokenHash:digest(accessToken),expiresAt}});
    return {accessToken,expiresAt:expiresAt.toISOString(),staff:profile(current)};
  },{isolationLevel:'Serializable'});
}

type StaffInput=Static<typeof staffInput>;
export async function saveStaff(db:Db,actor:Staff,id:string,changes:Partial<StaffInput>,create=false){
  if(actor.id===id&&changes.role&&changes.role!==actor.role) invalid('Không thể tự đổi quyền.');
  const hash=changes.password?await hashPassword(changes.password):undefined;
  return db.$transaction(async tx=>{
    const prior=create?null:profile(found(await tx.nhanVien.findUnique({where:{maNhanVien:id}})));
    const data={...prior,...changes};
    if(!data.name||!data.phone||!data.username||!data.gender||!data.started||!data.role)invalid('Thiếu thông tin nhân viên.');
    notFuture(data.started);
    if(prior&&data.started!==prior.started&&await tx.phieuMuon.findFirst({where:{maNhanVien:id,ngayMuon:{lt:new Date(data.started)}}}))
      conflict('Ngày vào làm sau ngày lập phiếu.');
    const username=data.username.toLowerCase();
    const fields={hoTen:checkLength(data.name,50),gioiTinh:data.gender,soDienThoai:data.phone,
      ngayVaoLam:new Date(data.started),tenDangNhap:username,role:data.role,...(hash?{matKhau:hash}:{})};
    const result=create?await tx.nhanVien.create({data:{maNhanVien:id,...fields}}):
      await tx.nhanVien.update({where:{maNhanVien:id},data:fields});
    if(prior&&(hash||prior.role!==data.role||prior.username!==username))
      await tx.staffSession.deleteMany({where:{staffId:id}});
    return profile(result);
  },{isolationLevel:'Serializable'});
}
