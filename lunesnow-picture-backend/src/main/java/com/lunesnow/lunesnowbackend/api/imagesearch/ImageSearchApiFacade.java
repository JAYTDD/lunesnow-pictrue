package com.lunesnow.lunesnowbackend.api.imagesearch;

import com.lunesnow.lunesnowbackend.api.imagesearch.model.ImageSearchResult;
import com.lunesnow.lunesnowbackend.api.imagesearch.sub.GetImageFirstUrlApi;
import com.lunesnow.lunesnowbackend.api.imagesearch.sub.GetImageListApi;
import com.lunesnow.lunesnowbackend.api.imagesearch.sub.GetImagePageUrlApi;
import com.lunesnow.lunesnowbackend.exception.BusinessException;
import com.lunesnow.lunesnowbackend.exception.ErrorCode;
import lombok.extern.slf4j.Slf4j;

import java.util.ArrayList;
import java.util.List;

@Slf4j
public class ImageSearchApiFacade {

    /**
     * 搜索图片
     * @param imageUrl
     * @return
     */
    public static List<ImageSearchResult> searchImage(String imageUrl) {
        log.info("========== 开始以图搜图 ==========");
        log.info("图片地址: {}", imageUrl);

        if (imageUrl == null || imageUrl.trim().isEmpty()) {
            log.warn("图片地址为空");
            throw new BusinessException(ErrorCode.PARAMS_ERROR, "图片地址不能为空");
        }

        try {
            // Step 1: 获取搜索页面地址
            log.info("---------- Step 1: 获取搜索页面地址 ----------");
            String imagePageUrl = GetImagePageUrlApi.getImagePageUrl(imageUrl);
            log.info("Step 1 完成，搜索页面地址: {}", imagePageUrl);

            if (imagePageUrl == null || imagePageUrl.trim().isEmpty()) {
                log.error("Step 1 失败: 未获取到搜索页面地址");
                throw new BusinessException(ErrorCode.OPERATION_ERROR, "未获取到搜索页面地址");
            }

            // Step 2: 获取图片列表页面地址
            log.info("---------- Step 2: 获取图片列表页面地址 ----------");
            String imageFirstUrl = GetImageFirstUrlApi.getImageFirstUrl(imagePageUrl);
            log.info("Step 2 完成，图片列表页面地址: {}", imageFirstUrl);

            if (imageFirstUrl == null || imageFirstUrl.trim().isEmpty()) {
                log.error("Step 2 失败: 未获取到图片列表页面地址");
                throw new BusinessException(ErrorCode.OPERATION_ERROR, "未获取到图片列表页面地址");
            }

            // Step 3: 获取图片列表
            log.info("---------- Step 3: 获取图片列表 ----------");
            List<ImageSearchResult> imageList = GetImageListApi.getImageList(imageFirstUrl);
            log.info("Step 3 完成，获取到 {} 张图片", imageList.size());

            log.info("========== 以图搜图完成 ==========");
            return imageList;

        } catch (BusinessException e) {
            log.error("以图搜图业务异常: {}", e.getMessage());
            throw e;
        } catch (Exception e) {
            log.error("以图搜图未知异常", e);
            throw new BusinessException(ErrorCode.OPERATION_ERROR, "以图搜图失败: " + e.getMessage());
        }
    }

    public static void main(String[] args) {
        List<ImageSearchResult> imageList = searchImage("https://example.com/logo.png");
        System.out.println("结果列表" + imageList);
    }
}
