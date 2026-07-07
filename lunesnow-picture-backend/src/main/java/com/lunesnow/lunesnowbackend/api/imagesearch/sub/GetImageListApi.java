package com.lunesnow.lunesnowbackend.api.imagesearch.sub;

import cn.hutool.core.util.StrUtil;
import cn.hutool.http.HttpResponse;
import cn.hutool.http.HttpUtil;
import cn.hutool.json.JSONArray;
import cn.hutool.json.JSONObject;
import cn.hutool.json.JSONUtil;
import com.lunesnow.lunesnowbackend.api.imagesearch.model.ImageSearchResult;
import com.lunesnow.lunesnowbackend.exception.BusinessException;
import com.lunesnow.lunesnowbackend.exception.ErrorCode;
import lombok.extern.slf4j.Slf4j;

import java.util.ArrayList;
import java.util.List;

/**
 * 获取图片列表（step 3）
 */
@Slf4j
public class GetImageListApi {

    private static final String USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

    /**
     * 获取图片列表
     *
     * @param url
     * @return
     */
    public static List<ImageSearchResult> getImageList(String url) {
        if (StrUtil.isBlank(url)) {
            log.warn("图片列表API地址为空");
            return new ArrayList<>();
        }

        log.info("Step 3: 开始获取图片列表，URL: {}", url);

        try {
            // 发起GET请求
            HttpResponse response = HttpUtil.createGet(url)
                    .header("User-Agent", USER_AGENT)
                    .header("Accept", "application/json, text/plain, */*")
                    .header("Accept-Language", "zh-CN,zh;q=0.9,en;q=0.8")
                    .timeout(10000)
                    .execute();

            // 获取响应内容
            int statusCode = response.getStatus();
            String body = response.body();

            log.info("图片列表接口响应状态码: {}", statusCode);
            log.info("图片列表接口响应内容长度: {}", body != null ? body.length() : 0);

            // 处理响应
            if (statusCode == 200) {
                return processResponse(body);
            } else {
                log.warn("图片列表接口返回非200状态码: {}, 响应: {}", statusCode, body);
                throw new BusinessException(ErrorCode.OPERATION_ERROR, "接口调用失败，状态码: " + statusCode);
            }
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            log.error("获取图片列表失败", e);
            throw new BusinessException(ErrorCode.OPERATION_ERROR, "获取图片列表失败: " + e.getMessage());
        }
    }

    /**
     * 处理接口响应内容
     *
     * @param responseBody 接口返回的JSON字符串
     */
    private static List<ImageSearchResult> processResponse(String responseBody) {
        if (StrUtil.isBlank(responseBody)) {
            log.warn("响应内容为空");
            return new ArrayList<>();
        }

        log.info("开始解析响应内容");

        try {
            // 解析响应对象
            JSONObject jsonObject = new JSONObject(responseBody);

            if (!jsonObject.containsKey("data")) {
                log.warn("响应中不包含 data 字段，响应内容: {}", responseBody.substring(0, Math.min(500, responseBody.length())));
                return new ArrayList<>();
            }

            JSONObject data = jsonObject.getJSONObject("data");

            if (!data.containsKey("list")) {
                log.warn("data 中不包含 list 字段，data: {}", data);
                return new ArrayList<>();
            }

            JSONArray list = data.getJSONArray("list");
            log.info("获取到 {} 条图片数据", list.size());

            List<ImageSearchResult> result = JSONUtil.toList(list, ImageSearchResult.class);
            log.info("成功解析 {} 条图片结果", result.size());

            return result;

        } catch (Exception e) {
            log.error("解析响应内容失败", e);
            log.warn("响应内容前500字符: {}", responseBody.substring(0, Math.min(500, responseBody.length())));
            return new ArrayList<>();
        }
    }

    public static void main(String[] args) {
        String url = "https://graph.baidu.com/ajax/pcsimi?carousel=503&entrance=GENERAL&extUiData%5BisLogoShow%5D=1&inspire=general_pc&limit=30&next=2&render_type=card&session_id=16250747570487381669&sign=1265ce97cd54acd88139901733452612&tk=4caaa&tpl_from=pc";
        List<ImageSearchResult> imageList = getImageList(url);
        System.out.println("搜索成功" + imageList);
    }
}