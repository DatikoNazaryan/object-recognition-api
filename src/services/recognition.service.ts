import { saveImage, deleteImage } from './image-storage.service.js';

import prisma from '../lib/prisma.js';

interface CreateRecognitionInput {
  userId: string;
  name: string;
  confidence: number;
  file: Express.Multer.File;
}

export const createRecognition = async ({
  userId,
  name,
  confidence,
  file,
}: CreateRecognitionInput) => {
  const user = await prisma.user.findUnique({
    where: {
      id: userId,
    },
    select: {
      id: true,
    },
  });

  if (!user) {
    throw new Error(
      `User not found for recognition: ${userId}`,
    );
  }

  const imageUrl = await saveImage('recognitions', file);

  console.log('Creating recognition:', {
    userId,
    name,
    confidence,
    imageUrl,
  });

  try {
    return await prisma.recognition.create({
      data: {
        userId,
        name,
        confidence,
        imageUrl,
      },
    });
  } catch (error) {
    // If database creation fails, remove the
    // image that was already saved.
    try {
      await deleteImage(imageUrl);
    } catch (deleteError) {
      console.error(
        'Failed to delete image after database error:',
        deleteError,
      );
    }

    throw error;
  }
};


export const getRecognitions = async (
  userId: string,
  search = '',
  page = 1,
  limit = 10,
) => {
  const skip = (page - 1) * limit;

  const where = {
    userId,
    ...(search.trim()
      ? {
        name: {
          contains: search.trim(),
          mode: 'insensitive' as const,
        },
      }
      : {}),
  };

  const [recognitions, total] = await Promise.all([
    prisma.recognition.findMany({
      where,
      orderBy: {
        createdAt: 'desc',
      },
      skip,
      take: limit,
    }),
    prisma.recognition.count({ where }),
  ]);

  const totalPages = Math.ceil(total / limit);

  return {
    recognitions,
    page,
    limit,
    total,
    totalPages,
    hasNextPage: page < totalPages,
    hasPreviousPage: page > 1,
  };
};

export const getRecognitionById = async (
  id: string,
  userId: string,
) => {
  return prisma.recognition.findFirst({
    where: {
      id,
      userId,
    },
  });
};

export const deleteRecognition = async (
  id: string,
  userId: string,
) => {
  const recognition =
    await prisma.recognition.findFirst({
      where: {
        id,
        userId,
      },
    });

  if (!recognition) {
    return false;
  }

  await prisma.recognition.delete({
    where: {
      id: recognition.id,
    },
  });

  if (recognition.imageUrl) {
    try {
      await deleteImage(recognition.imageUrl);
    } catch (error) {
      console.error(
        'Failed to delete recognition image:',
        error,
      );
    }
  }

  return true;
};
