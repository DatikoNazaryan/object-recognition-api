import { saveImage, deleteImage, deleteLocalImage } from './image-storage.service.js';

import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

import prisma from '../lib/prisma.js';

interface AuthResponse {
  token: string;
  user: {
    id: string;
    name: string;
    email: string;
    avatar: string | null;
  };
}

const getJwtSecret = (): string => {
  const secret = process.env.JWT_SECRET;

  if (!secret) {
    throw new Error('JWT_SECRET is not defined');
  }

  return secret;
};

const createToken = (userId: string): string => {
  return jwt.sign(
    {
      id: userId,
    },
    getJwtSecret(),
    {
      expiresIn: '7d',
    },
  );
};

export const registerUser = async (
  name: string,
  email: string,
  password: string,
): Promise<AuthResponse> => {
  const normalizedEmail = email.trim().toLowerCase();

  const existingUser = await prisma.user.findUnique({
    where: {
      email: normalizedEmail,
    },
  });

  if (existingUser) {
    throw new Error('EMAIL_ALREADY_EXISTS');
  }

  const hashedPassword = await bcrypt.hash(
    password,
    10,
  );

  const user = await prisma.user.create({
    data: {
      name: name.trim(),
      email: normalizedEmail,
      passwordHash: hashedPassword,
    },
  });

  const token = createToken(user.id);

  return {
    token,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      avatar: user.avatar,
    },
  };
};

export const loginUser = async (
  email: string,
  password: string,
): Promise<AuthResponse> => {
  const normalizedEmail = email.trim().toLowerCase();

  const user = await prisma.user.findUnique({
    where: {
      email: normalizedEmail,
    },
  });

  if (!user) {
    throw new Error('INVALID_CREDENTIALS');
  }

  const isPasswordValid = await bcrypt.compare(
    password,
    user.passwordHash,
  );

  if (!isPasswordValid) {
    throw new Error('INVALID_CREDENTIALS');
  }

  const token = createToken(user.id);

  return {
    token,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      avatar: user.avatar,
    },
  };
};

export const getAllUsers = async () => {
  return prisma.user.findMany({
    select: {
      id: true,
      name: true,
      email: true,
      avatar: true,
    },
    orderBy: {
      createdAt: 'desc',
    },
  });
};

export const updateUserField = async (
  userId: string,
  field: 'name' | 'password',
  value: string,
) => {
  const user = await prisma.user.findUnique({
    where: {
      id: userId,
    },
  });

  if (!user) {
    throw new Error('USER_NOT_FOUND');
  }

  if (field === 'name') {
    return prisma.user.update({
      where: {
        id: userId,
      },
      data: {
        name: value.trim(),
      },
      select: {
        id: true,
        name: true,
        email: true,
        avatar: true,
      },
    });
  }

  const hashedPassword = await bcrypt.hash(
    value,
    10,
  );

  return prisma.user.update({
    where: {
      id: userId,
    },
    data: {
      passwordHash: hashedPassword,
    },
    select: {
      id: true,
      name: true,
      email: true,
      avatar: true,
    },
  });
};

export const updateUserAvatar = async (
  userId: string,
  file: Express.Multer.File,
) => {
  const user = await prisma.user.findUnique({
    where: {
      id: userId,
    },
    select: {
      id: true,
      avatar: true,
    },
  });

  if (!user) {
    throw new Error('USER_NOT_FOUND');
  }

  const avatarUrl = await saveImage('avatars', file);

  let updatedUser;
  try {
    updatedUser = await prisma.user.update({
      where: {
        id: userId,
      },
      data: {
        avatar: avatarUrl,
      },
      select: {
        id: true,
        name: true,
        email: true,
        avatar: true,
      },
    });
  } catch (error) {
    await deleteImage(avatarUrl).catch(console.error);
    throw error;
  }

  if (user.avatar) {
    try {
      await deleteImage(user.avatar);
    } catch (error) {
      console.error(
        'Failed to delete old avatar:',
        error,
      );
    }
  }

  return updatedUser;
};

export const deleteUser = async (
  userId: string,
): Promise<void> => {
  const imagePaths = await prisma.$transaction(async (tx) => {
    const user = await tx.user.findUnique({
      where: { id: userId },
      select: {
        avatar: true,
        recognitions: { select: { imageUrl: true } },
      },
    });

    if (!user) {
      throw new Error('USER_NOT_FOUND');
    }

    const paths = [...new Set(
      [user.avatar, ...user.recognitions.map(({ imageUrl }) => imageUrl)]
        .filter((imagePath): imagePath is string => imagePath !== null),
    )];

    if (paths.length > 0) {
      await tx.storedImage.deleteMany({ where: { path: { in: paths } } });
    }

    // Recognition rows are removed by the User foreign key's ON DELETE CASCADE.
    // Keep image cleanup in the same transaction so either all DB data is removed
    // or the account, history and images remain available for a retry.
    await tx.user.delete({ where: { id: userId } });
    return paths;
  });

  for (const imagePath of imagePaths) {
    try {
      await deleteLocalImage(imagePath);
    } catch (error) {
      console.error(
        'Failed to delete legacy user image:',
        error,
      );
    }
  }
};
