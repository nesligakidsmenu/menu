/* NESLIGA ADMIN PANEL */

(() => {
    "use strict";
    console.log("APP JS YENI SURUM CALISTI");

    const DEFAULT_IMAGE = "../assets/images/logo/gorsel-yok.png";
    const state = {
        products: [],
        filteredProducts: [],
        categories: [],
        selectedProduct: null,
        hasPendingOrderChanges: false
    };

    const $ = (selector) => document.querySelector(selector);

    const elements = {
        loginScreen: $("#loginScreen"),
        dashboard: $("#dashboard"),
        password: $("#password"),
        loginButton: $("#loginBtn"),
        loginError: $("#loginError"),
        menuItems: [...document.querySelectorAll(".menuItem")],
        pages: [$("#productsPage"), $("#categoriesPage"), $("#imagesPage"), $("#settingsPage")],
        productEditor: $("#productEditor"),
        search: $("#searchInput"),
        productList: $("#productList"),
        newProductButtons: [$("#newProductBtn"), $("#newProductBtn2")],
        saveButton: $("#saveBtn"),
        deleteButton: $("#deleteBtn"),
        cancelButton: $("#cancelBtn"),
        imagePreview: $("#imagePreview"),
        imageInput: $("#imageInput"),
        selectImageButton: $("#selectImageBtn"),
        name: $("#editName"),
        price: $("#editPrice"),
        category: $("#editCategory"),
        subCategory: $("#editSubCategory"),
        description: $("#editDescription"),
        calories: $("#editCalories"),
        ingredients: $("#editIngredients"),
        allergens: $("#editAllergens"),
        caffeine: $("#editCaffeine"),
        vegetarian: $("#editVegetarian"),
        recommended: $("#editRecommended"),
        active: $("#editActive"),
        categoryList: $("#categoryList"),
        generateCategoriesButton: $("#generateCategoriesBtn"),
        newCategoryButton: $("#newCategoryBtn"),
        newSubCategoryButton: $("#newSubCategoryBtn"),
        saveCategoriesButton: $("#saveCategoriesBtn")
    };

    document.addEventListener("DOMContentLoaded", initialise);

    async function initialise() {
        bindEvents();
        await checkLogin();
    }

    function bindEvents() {
        elements.loginButton?.addEventListener("click", login);
        elements.password?.addEventListener("keydown", (event) => {
            if (event.key === "Enter") login();
        });

        elements.search?.addEventListener("input", filterProducts);
        elements.category?.addEventListener("change", () => populateSubCategoryOptions());
        elements.imageInput?.addEventListener("change", previewImage);
        elements.selectImageButton?.addEventListener("click", () => elements.imageInput?.click());
        elements.imagePreview?.addEventListener("click", () => elements.imageInput?.click());

        elements.newProductButtons.filter(Boolean).forEach((button) => {
            button.addEventListener("click", createProduct);
        });
        elements.saveButton?.addEventListener("click", saveCurrentProduct);
        elements.deleteButton?.addEventListener("click", deleteCurrentProduct);
        elements.cancelButton?.addEventListener("click", () => clearEditor());

        elements.menuItems.forEach((item, index) => {
            item.addEventListener("click", () => openPage(index));
        });

        elements.generateCategoriesButton?.addEventListener("click", generateCategoriesFromProducts);
        elements.newCategoryButton?.addEventListener("click", addCategory);
        elements.newSubCategoryButton?.addEventListener("click", addSubCategoryFromToolbar);
        elements.saveCategoriesButton?.addEventListener("click", saveCategories);
    }

    async function login() {
        const password = elements.password?.value.trim() || "";
        elements.loginError.textContent = "";

        if (!password) {
            elements.loginError.textContent = "Şifrenizi girin.";
            elements.password?.focus();
            return;
        }

        const originalLabel = elements.loginButton.textContent;

        try {
            setButtonBusy(elements.loginButton, "Kontrol ediliyor...");
            await apiLogin(password);
            elements.password.value = "";
            await openDashboard();
        } catch (error) {
            console.error(error);
            elements.loginError.textContent = error.message || "Giriş yapılamadı. Lütfen tekrar deneyin.";
            elements.password?.focus();
        } finally {
            restoreButton(elements.loginButton, originalLabel);
        }
    }

    async function checkLogin() {
        if (!apiIsAuthenticated()) {
            showLogin();
            return;
        }

        try {
            await apiCheckSession();
            await openDashboard();
        } catch {
            apiLogout();
            showLogin();
        }
    }

    function showLogin() {
        elements.loginScreen?.classList.remove("hidden");
        elements.dashboard?.classList.add("hidden");
        elements.password?.focus();
    }

    async function openDashboard() {
        elements.loginScreen?.classList.add("hidden");
        elements.dashboard?.classList.remove("hidden");
        openPage(0);
        showLoading();

        const [categoryResult, productResult] = await Promise.allSettled([
            apiGetCategories(),
            apiGetProducts()
        ]);

        if (categoryResult.status === "fulfilled") {
            state.categories = normaliseCategories(categoryResult.value);
        } else {
            console.error(categoryResult.reason);
            state.categories = [];
            toast("Uyarı", "Kategoriler yüklenemedi. Ürün verisinden oluşturulacak.", "error");
        }

        if (productResult.status === "fulfilled") {
            state.products = normaliseProducts(productResult.value);
            state.filteredProducts = [...state.products];
            state.hasPendingOrderChanges = false;
        } else {
            console.error(productResult.reason);
            state.products = [];
            state.filteredProducts = [];
            toast("Hata", "Ürünler yüklenemedi. API bağlantısını kontrol edin.", "error");
        }

        ensureProductCategories();
        renderCategories();
        populateCategoryOptions();
        renderProducts();
        clearEditor({ render: false });
    }

    function normaliseProducts(value) {
        if (!Array.isArray(value)) return [];

        const usedOrders = new Set();
        let nextOrder = 1;

        const products = value.map((product) => {
            const candidate = Number(product?.order);
            let order = Number.isInteger(candidate) && candidate > 0 ? candidate : 0;

            if (!order || usedOrders.has(order)) {
                while (usedOrders.has(nextOrder)) nextOrder += 1;
                order = nextOrder;
            }

            usedOrders.add(order);
            nextOrder = Math.max(nextOrder, order + 1);
            return { ...product, order };
        });

        return sortProductsByOrder(products);
    }

    function normaliseCategories(value) {
        if (!Array.isArray(value)) return [];

        return value
            .filter((category) => category && category.id)
            .map((category) => ({
                id: String(category.id),
                name: String(category.name || category.id),
                subCategories: uniqueStringsPreserveOrder(category.subCategories || []),
                ...(category.image ? { image: String(category.image) } : {}),
                ...(category.subCategoryImages && typeof category.subCategoryImages === "object"
                    ? { subCategoryImages: { ...category.subCategoryImages } } : {}),
                ...(category.subCategoryNames && typeof category.subCategoryNames === "object"
                    ? { subCategoryNames: { ...category.subCategoryNames } } : {})
            }));
    }

    function ensureProductCategories() {
        const categoryMap = new Map(state.categories.map((category) => [category.id, category]));

        state.products.forEach((product) => {
            const categoryId = String(product.anaKategori || "").trim();
            const subCategory = String(product.altKategori || "").trim();
            if (!categoryId) return;

            if (!categoryMap.has(categoryId)) {
                const category = {
                    id: categoryId,
                    name: prettifySlug(categoryId),
                    subCategories: []
                };
                state.categories.push(category);
                categoryMap.set(categoryId, category);
            }

            if (subCategory && !categoryMap.get(categoryId).subCategories.includes(subCategory)) {
                categoryMap.get(categoryId).subCategories.push(subCategory);
            }
        });

        state.categories.forEach((category) => {
            category.subCategories = uniqueStringsPreserveOrder(category.subCategories);
        });
    }

    function filterProducts() {
        const query = normaliseSearch(elements.search?.value || "");

        state.filteredProducts = !query
            ? [...state.products]
            : state.products.filter((product) => {
                const searchable = [
                    product.isim,
                    product.anaKategori,
                    product.altKategori,
                    categoryName(product.anaKategori)
                ].join(" ");

                return normaliseSearch(searchable).includes(query);
            });

        renderProducts();
    }

    function renderProducts() {
        if (!elements.productList) return;
        elements.productList.replaceChildren();

        const visibleProducts = sortProductsByOrder(state.filteredProducts);

        if (!visibleProducts.length) {
            const row = document.createElement("tr");
            const cell = document.createElement("td");
            cell.colSpan = 4;
            cell.className = "text-center";
            cell.textContent = state.products.length ? "Aramanızla eşleşen ürün bulunamadı." : "Henüz ürün bulunmuyor.";
            row.append(cell);
            elements.productList.append(row);
            return;
        }

        const orderedProducts = sortProductsByOrder(state.products);

        visibleProducts.forEach((product) => {
            const row = document.createElement("tr");
            row.dataset.id = String(product.id);

            if (String(state.selectedProduct?.id) === String(product.id)) {
                row.classList.add("selected");
            }

            const nameCell = document.createElement("td");
            nameCell.textContent = `${product.isim || "İsimsiz ürün"}${product.aktif === false ? " (Menüde gizli)" : ""}`;

            const categoryCell = document.createElement("td");
            categoryCell.append(document.createTextNode(categoryName(product.anaKategori)));
            if (product.altKategori) {
                categoryCell.append(document.createElement("br"));
                const subCategory = document.createElement("small");
                const parentCategory = state.categories.find((item) => item.id === product.anaKategori);
                subCategory.textContent = parentCategory?.subCategoryNames?.[product.altKategori] || product.altKategori;
                categoryCell.append(subCategory);
            }

            const priceCell = document.createElement("td");
            priceCell.textContent = `₺${formatPrice(product.fiyat)}`;
            const actionCell = document.createElement("td");
            const productIndex = orderedProducts.findIndex((item) => String(item.id) === String(product.id));

            const upButton = createButton("↑", "editBtn", () => moveProductUp(product.id));
            upButton.title = "Ürünü yukarı taşı";
            upButton.setAttribute("aria-label", `${product.isim || "Ürün"} ürününü yukarı taşı`);
            upButton.disabled = productIndex <= 0;

            const downButton = createButton("↓", "editBtn", () => moveProductDown(product.id));
            downButton.title = "Ürünü aşağı taşı";
            downButton.setAttribute("aria-label", `${product.isim || "Ürün"} ürününü aşağı taşı`);
            downButton.disabled = productIndex < 0 || productIndex >= orderedProducts.length - 1;

            const editButton = createButton("Düzenle", "editBtn", () => selectProduct(product.id));
            const deleteButton = createButton("Sil", "deleteBtn", () => deleteProduct(product.id));

            actionCell.append(upButton, downButton, editButton, deleteButton);
            row.append(nameCell, categoryCell, priceCell, actionCell);
            elements.productList.append(row);
        });
    }

    function selectProduct(id) {
        const product = state.products.find((item) => String(item.id) === String(id));
        if (!product) return;

        state.selectedProduct = { ...product };
        fillEditor(state.selectedProduct);
        renderProducts();
    }

    function createProduct() {
        clearEditor({ render: false });
        state.selectedProduct = createEmptyProduct();
        populateCategoryOptions();
        elements.name?.focus();
        renderProducts();
    }

    function createEmptyProduct() {
        return {
            id: createId(),
            order: 1,
            anaKategori: "",
            altKategori: "",
            isim: "",
            fiyat: 0,
            resim: "",
            aciklama: "",
            kalori: 0,
            icerik: [],
            alerjen: [],
            kafein: false,
            vejetaryen: false,
            onerilen: false,
            aktif: true
        };
    }

    function fillEditor(product) {
        elements.name.value = product.isim || "";
        elements.price.value = product.fiyat ?? "";
        elements.description.value = product.aciklama || "";
        elements.calories.value = product.kalori ?? "";
        elements.ingredients.value = Array.isArray(product.icerik) ? product.icerik.join("\n") : "";
        elements.allergens.value = Array.isArray(product.alerjen) ? product.alerjen.join(", ") : "";
        elements.caffeine.checked = Boolean(product.kafein);
        elements.vegetarian.checked = Boolean(product.vejetaryen);
        elements.recommended.checked = Boolean(product.onerilen);
        elements.active.checked = product.aktif !== false;
        elements.imagePreview.src = imageUrl(product.resim);
        elements.imagePreview.alt = product.isim ? `${product.isim} ürün görseli` : "Seçilen ürün görseli";
        elements.imageInput.value = "";

        populateCategoryOptions(product.anaKategori, product.altKategori);
    }

    function clearEditor({ render = true } = {}) {
        elements.name.value = "";
        elements.price.value = "";
        elements.description.value = "";
        elements.calories.value = "";
        elements.ingredients.value = "";
        elements.allergens.value = "";
        elements.caffeine.checked = false;
        elements.vegetarian.checked = false;
        elements.recommended.checked = false;
        elements.active.checked = true;
        elements.imageInput.value = "";
        elements.imagePreview.src = DEFAULT_IMAGE;
        elements.imagePreview.alt = "Seçilen ürün görseli";
        state.selectedProduct = null;
        populateCategoryOptions();

        if (render) renderProducts();
    }

    function populateCategoryOptions(selectedCategory = "", selectedSubCategory = "") {
        if (!elements.category) return;

        const chosenCategory = selectedCategory || elements.category.value || "";
        elements.category.replaceChildren(createOption("", "Kategori seçin"));

        state.categories.forEach((category) => {
            elements.category.append(createOption(category.id, category.name));
        });

        elements.category.value = chosenCategory;
        populateSubCategoryOptions(selectedSubCategory);
    }

    function populateSubCategoryOptions(selectedSubCategory = "") {
        if (!elements.subCategory) return;

        const category = state.categories.find((item) => item.id === elements.category.value);
        const chosenSubCategory = selectedSubCategory || elements.subCategory.value || "";
        elements.subCategory.replaceChildren(createOption("", "Alt kategori seçin"));

        (category?.subCategories || []).forEach((subCategory) => {
            elements.subCategory.append(createOption(
                subCategory,
                category?.subCategoryNames?.[subCategory] || subCategory
            ));
        });

        elements.subCategory.value = chosenSubCategory;
    }

    function previewImage() {
        const file = elements.imageInput?.files?.[0];
        if (!file) return;

        try {
            if (typeof validateImage === "function") validateImage(file);
        } catch (error) {
            elements.imageInput.value = "";
            toast("Uyarı", error.message || "Geçerli bir resim seçin.", "error");
            return;
        }

        const reader = new FileReader();
        reader.addEventListener("load", () => {
            elements.imagePreview.src = String(reader.result || DEFAULT_IMAGE);
        });
        reader.readAsDataURL(file);
    }

    async function saveCurrentProduct() {
        if (!state.selectedProduct && !state.hasPendingOrderChanges) {
            toast("Uyarı", "Kaydetmek için önce bir ürün seçin veya yeni ürün oluşturun.", "error");
            return;
        }

        const originalLabel = elements.saveButton.textContent;

        try {
            setButtonBusy(elements.saveButton, "Kaydediliyor...");

            if (!state.selectedProduct) {
                await apiSaveProducts(sortProductsByOrder(state.products));
                state.products = sortProductsByOrder(state.products);
                state.hasPendingOrderChanges = false;
                filterProducts();
                toast("Başarılı", "Ürün sıralaması kaydedildi.", "success");
                return;
            }

            let imageName = state.selectedProduct.resim || "";

            console.log("FILES:", elements.imageInput?.files);
            console.log("FILES LENGTH:", elements.imageInput?.files?.length);

            if (elements.imageInput?.files?.length) {

    console.log("INPUT VALUE:", elements.name.value);

   console.log("APP NAME =", elements.name.value);

    imageName = await apiUploadImage(
    elements.imageInput.files[0],
    elements.name.value.trim()
);
}

            const product = readProductForm(imageName);
            if (!validateProduct(product)) return;

            const productIndex = state.products.findIndex((item) => String(item.id) === String(product.id));
            let nextProducts;

            if (productIndex === -1) {
                product.order = 1;
                nextProducts = state.products.map((item) => ({
                    ...item,
                    order: Number(item.order) + 1
                }));
                nextProducts.push(product);
            } else {
                nextProducts = state.products.map((item) => (
                    String(item.id) === String(product.id) ? product : item
                ));
            }

            nextProducts = sortProductsByOrder(nextProducts);
            await apiSaveProducts(nextProducts);

            state.products = nextProducts;
            state.selectedProduct = { ...product };
            state.hasPendingOrderChanges = false;
            ensureProductCategories();
            populateCategoryOptions(product.anaKategori, product.altKategori);
            renderCategories();
            filterProducts();
            fillEditor(product);
            toast("Başarılı", productIndex === -1 ? "Yeni ürün en üst sırada kaydedildi." : "Ürün başarıyla kaydedildi.", "success");
        } catch (error) {
            console.error(error);
            toast("Hata", error.message || "Ürün kaydedilemedi.", "error");
        } finally {
            restoreButton(elements.saveButton, originalLabel);
        }
    }

    function readProductForm(imageName) {
        const currentProduct = state.products.find((item) => String(item.id) === String(state.selectedProduct?.id));

        return {
            id: state.selectedProduct.id,
            order: Number(currentProduct?.order || state.selectedProduct.order || 1),
            anaKategori: elements.category.value.trim(),
            altKategori: elements.subCategory.value.trim(),
            isim: elements.name.value.trim(),
            fiyat: Number(elements.price.value),
            resim: imageName,
            aciklama: elements.description.value.trim(),
            kalori: Number(elements.calories.value) || 0,
            icerik: commaSeparatedValues(elements.ingredients.value),
            alerjen: commaSeparatedValues(elements.allergens.value),
            kafein: elements.caffeine.checked,
            vejetaryen: elements.vegetarian.checked,
            onerilen: elements.recommended.checked,
            aktif: elements.active.checked
        };
    }

    function validateProduct(product) {
        if (!product.isim) {
            toast("Uyarı", "Ürün adı zorunludur.", "error");
            elements.name.focus();
            return false;
        }

        if (!product.anaKategori) {
            toast("Uyarı", "Ana kategori seçin.", "error");
            elements.category.focus();
            return false;
        }

        if (!product.altKategori) {
            toast("Uyarı", "Alt kategori seçin.", "error");
            elements.subCategory.focus();
            return false;
        }

        if (!Number.isFinite(product.fiyat) || product.fiyat < 0) {
            toast("Uyarı", "Geçerli bir fiyat girin.", "error");
            elements.price.focus();
            return false;
        }

        return true;
    }

    async function deleteCurrentProduct() {
        if (!state.selectedProduct) {
            toast("Uyarı", "Silinecek bir ürün seçin.", "error");
            return;
        }

        await deleteProduct(state.selectedProduct.id);
    }

    async function deleteProduct(id) {
        const product = state.products.find((item) => String(item.id) === String(id));

        if (!product) {
            clearEditor();
            return;
        }

        if (!window.confirm(`“${product.isim}” ürününü silmek istediğinize emin misiniz?`)) return;

        const nextProducts = state.products.filter((item) => String(item.id) !== String(id));
        const originalLabel = elements.deleteButton.textContent;

        try {
            setButtonBusy(elements.deleteButton, "Siliniyor...");
            await apiSaveProducts(sortProductsByOrder(nextProducts));
            state.products = sortProductsByOrder(nextProducts);
            state.filteredProducts = [...state.products];
            state.selectedProduct = null;
            state.hasPendingOrderChanges = false;
            clearEditor({ render: false });
            ensureProductCategories();
            renderCategories();
            filterProducts();
            toast("Başarılı", "Ürün silindi.", "success");
        } catch (error) {
            console.error(error);
            toast("Hata", error.message || "Ürün silinemedi.", "error");
        } finally {
            restoreButton(elements.deleteButton, originalLabel);
        }
    }

    function moveProductUp(id) {
        moveProduct(id, -1);
    }

    function moveProductDown(id) {
        moveProduct(id, 1);
    }

    function moveProduct(id, direction) {
        const orderedProducts = sortProductsByOrder(state.products);
        const index = orderedProducts.findIndex((item) => String(item.id) === String(id));
        const neighbourIndex = index + direction;

        if (index < 0 || neighbourIndex < 0 || neighbourIndex >= orderedProducts.length) return;

        const product = orderedProducts[index];
        const neighbour = orderedProducts[neighbourIndex];
        const productOrder = product.order;

        product.order = neighbour.order;
        neighbour.order = productOrder;
        state.hasPendingOrderChanges = true;
        syncSelectedProductOrder(product);
        syncSelectedProductOrder(neighbour);
        filterProducts();
        toast("Hazır", "Sıralama değişti. Kalıcı hale getirmek için Kaydet'e basın.", "success");
    }

    function syncSelectedProductOrder(product) {
        if (String(state.selectedProduct?.id) === String(product.id)) {
            state.selectedProduct.order = product.order;
        }
    }

    function sortProductsByOrder(products) {
        return [...products].sort((first, second) => {
            const orderDifference = Number(first.order) - Number(second.order);
            if (orderDifference) return orderDifference;
            return String(first.id).localeCompare(String(second.id), "tr-TR", { numeric: true });
        });
    }

    function renderCategories() {
        if (!elements.categoryList) return;
        elements.categoryList.replaceChildren();

        if (!state.categories.length) {
            const empty = document.createElement("p");
            empty.className = "text-center";
            empty.textContent = "Henüz kategori bulunmuyor.";
            elements.categoryList.append(empty);
            return;
        }

        state.categories.forEach((category, index) => {
            const card = document.createElement("article");
            card.className = "categoryCard";

            const header = document.createElement("div");
            header.className = "categoryHeader";
            const title = document.createElement("h3");
            title.textContent = category.name;
            if (category.image) {
                const image = document.createElement("img");
                image.className = "categoryAdminThumb";
                image.src = `../${String(category.image).replace(/^\.\//, "")}`;
                image.alt = `${category.name} görseli`;
                header.append(image);
            }

            const moveUpButton = createButton("↑", "moveCategoryUp", () => moveCategory(category.id, -1));
            moveUpButton.disabled = index === 0;
            moveUpButton.title = "Bir sıra yukarı taşı";
            moveUpButton.setAttribute("aria-label", `${category.name} kategorisini yukarı taşı`);

            const moveDownButton = createButton("↓", "moveCategoryDown", () => moveCategory(category.id, 1));
            moveDownButton.disabled = index === state.categories.length - 1;
            moveDownButton.title = "Bir sıra aşağı taşı";
            moveDownButton.setAttribute("aria-label", `${category.name} kategorisini aşağı taşı`);

            const editCategoryButton = createButton("Düzenle", "editCategory", () => editCategory(category.id));
            editCategoryButton.setAttribute("aria-label", `${category.name} kategorisini düzenle`);
            const deleteCategoryButton = createButton("Sil", "deleteCategory", () => deleteCategory(category.id));
            deleteCategoryButton.setAttribute("aria-label", `${category.name} kategorisini sil`);
            header.append(title, moveUpButton, moveDownButton, editCategoryButton, deleteCategoryButton);

            const subCategoryList = document.createElement("div");
            subCategoryList.className = "subCategoryList";
            category.subCategories.forEach((subCategory, subIndex) => {
                const row = document.createElement("div");
                row.className = "subCategoryRow";
                const label = document.createElement("span");
                label.className = "subCategoryLabel";
                label.textContent = category.subCategoryNames?.[subCategory] || subCategory;
                const subImagePath = category.subCategoryImages?.[subCategory];
                if (subImagePath) {
                    const thumb = document.createElement("img");
                    thumb.className = "categoryAdminThumb";
                    thumb.src = `../${String(subImagePath).replace(/^\.\//, "")}`;
                    thumb.alt = `${subCategory} görseli`;
                    row.append(thumb);
                }

                const moveSubUpButton = createButton("↑", "moveSubCategoryUp", () => moveSubCategory(category.id, subCategory, -1));
                moveSubUpButton.disabled = subIndex === 0;
                moveSubUpButton.title = "Alt kategoriyi bir sıra yukarı taşı";
                moveSubUpButton.setAttribute("aria-label", `${subCategory} alt kategorisini yukarı taşı`);

                const moveSubDownButton = createButton("↓", "moveSubCategoryDown", () => moveSubCategory(category.id, subCategory, 1));
                moveSubDownButton.disabled = subIndex === category.subCategories.length - 1;
                moveSubDownButton.title = "Alt kategoriyi bir sıra aşağı taşı";
                moveSubDownButton.setAttribute("aria-label", `${subCategory} alt kategorisini aşağı taşı`);

                const editSubButton = createButton("Düzenle", "editSubCategory", () => editSubCategory(category.id, subCategory));
                editSubButton.setAttribute("aria-label", `${subCategory} alt kategorisini düzenle`);
                const deleteSubButton = createButton("Sil", "deleteSubCategory", () => deleteSubCategory(category.id, subCategory));
                deleteSubButton.setAttribute("aria-label", `${subCategory} alt kategorisini sil`);
                row.append(label, moveSubUpButton, moveSubDownButton, editSubButton, deleteSubButton);
                subCategoryList.append(row);
            });

            const addSubButton = createButton("Alt kategori ekle", "addSubCategory", () => addSubCategory(category.id));
            card.append(header, subCategoryList, addSubButton);
            elements.categoryList.append(card);
        });
    }

    function moveCategory(categoryId, direction) {
        const index = state.categories.findIndex((category) => category.id === categoryId);
        const targetIndex = index + direction;
        if (index < 0 || targetIndex < 0 || targetIndex >= state.categories.length) return;

        [state.categories[index], state.categories[targetIndex]] =
            [state.categories[targetIndex], state.categories[index]];

        renderCategories();
        toast("Sıralama değişti", "Yeni sırayı kalıcı yapmak için Kategorileri Kaydet düğmesine basın.", "success");
    }

    function moveSubCategory(categoryId, subCategory, direction) {
        const category = state.categories.find((item) => item.id === categoryId);
        if (!category || !Array.isArray(category.subCategories)) return;

        const index = category.subCategories.indexOf(subCategory);
        const targetIndex = index + direction;
        if (index < 0 || targetIndex < 0 || targetIndex >= category.subCategories.length) return;

        [category.subCategories[index], category.subCategories[targetIndex]] =
            [category.subCategories[targetIndex], category.subCategories[index]];

        renderCategories();
        toast("Sıralama değişti", "Alt kategori sırasını kalıcı yapmak için Kategorileri Kaydet düğmesine basın.", "success");
    }

    function editCategory(categoryId) {
        const category = state.categories.find((item) => item.id === categoryId);
        if (!category) return;
        const modal = document.createElement("div");
        modal.className = "categoryCreateOverlay";
        modal.innerHTML = `
          <form class="categoryCreateDialog">
            <h2>Ana kategoriyi düzenle</h2>
            <label>Kategori adı<input name="categoryName" type="text" maxlength="80" required></label>
            <label>Görseli değiştir (isteğe bağlı)<input name="categoryImage" type="file" accept="image/png,image/jpeg,image/webp"></label>
            <img class="categoryCreatePreview" alt="Görsel önizlemesi" hidden>
            <p class="categoryCreateHint">Yeni görsel seçmezsen mevcut görsel korunur.</p>
            <div class="categoryCreateActions"><button type="button" class="categoryCreateCancel">İptal</button><button type="submit" class="categoryCreateSubmit">Değişiklikleri uygula</button></div>
          </form>`;
        document.body.append(modal);
        const form = modal.querySelector("form");
        form.elements.categoryName.value = category.name;
        const fileInput = form.elements.categoryImage;
        const preview = modal.querySelector(".categoryCreatePreview");
        if (category.image) { preview.src = `../${String(category.image).replace(/^\.\//, "")}`; preview.hidden = false; }
        const close = () => modal.remove();
        modal.querySelector(".categoryCreateCancel").addEventListener("click", close);
        modal.addEventListener("click", (event) => { if (event.target === modal) close(); });
        fileInput.addEventListener("change", () => {
            const file = fileInput.files?.[0];
            if (!file) return;
            if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 10 * 1024 * 1024) {
                toast("Uyarı", "JPG, PNG veya WEBP seçin; dosya 10 MB'dan küçük olmalı.", "error");
                fileInput.value = ""; return;
            }
            preview.src = URL.createObjectURL(file); preview.hidden = false;
        });
        form.addEventListener("submit", async (event) => {
            event.preventDefault();
            const name = String(form.elements.categoryName.value || "").trim();
            if (!name) return;
            // Düzenleme sırasında kategori kimliği sabit kalır; yalnızca görünen ad değişir.
            // Aynı ada sahip başka bir kategori varsa yanlışlıkla yinelenmesini önle.
            if (state.categories.some((item) =>
                item.id !== category.id &&
                item.name.toLocaleLowerCase("tr-TR") === name.toLocaleLowerCase("tr-TR")
            )) {
                toast("Uyarı", "Bu isimde başka bir kategori var.", "error"); return;
            }
            const submit = modal.querySelector(".categoryCreateSubmit");
            submit.disabled = true; submit.textContent = "Kaydediliyor...";
            try {
                const file = fileInput.files?.[0];
                if (file) {
                    const uploaded = await apiUploadImage(file, `kategori-${category.id}`);
                    category.image = `assets/images/products/${uploaded}`;
                }
                category.name = name;
                renderCategories(); populateCategoryOptions(category.id); renderProducts();
                toast("Hazır", "Kategori güncellendi. Kalıcı hale getirmek için Kategorileri Kaydet'e basın.", "success");
                close();
            } catch (error) {
                console.error(error); toast("Hata", error.message || "Kategori güncellenemedi.", "error");
                submit.disabled = false; submit.textContent = "Değişiklikleri uygula";
            }
        });
    }

    function addCategory() {
        // Form modalı: kategori adı ve isteğe bağlı görsel birlikte seçilir.
        const modal = document.createElement("div");
        modal.className = "categoryCreateOverlay";
        modal.innerHTML = `
          <form class="categoryCreateDialog">
            <h2>Yeni ana kategori</h2>
            <label>Kategori adı<input name="categoryName" type="text" maxlength="80" required placeholder="Örn. Kahvaltılıklar"></label>
            <label>Kategori görseli (isteğe bağlı)<input name="categoryImage" type="file" accept="image/png,image/jpeg,image/webp"></label>
            <img class="categoryCreatePreview" alt="Görsel önizlemesi" hidden>
            <p class="categoryCreateHint">JPG, PNG veya WEBP; en fazla 10 MB. Görsel seçmezsen varsayılan simge kullanılır.</p>
            <div class="categoryCreateActions"><button type="button" class="categoryCreateCancel">İptal</button><button type="submit" class="categoryCreateSubmit">Kategori ekle</button></div>
          </form>`;
        document.body.append(modal);
        const form = modal.querySelector("form");
        const fileInput = form.elements.categoryImage;
        const preview = modal.querySelector(".categoryCreatePreview");
        const close = () => modal.remove();
        modal.querySelector(".categoryCreateCancel").addEventListener("click", close);
        modal.addEventListener("click", (event) => { if (event.target === modal) close(); });
        fileInput.addEventListener("change", () => {
            const file = fileInput.files?.[0];
            if (!file) { preview.hidden = true; preview.removeAttribute("src"); return; }
            if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) {
                toast("Uyarı", "JPG, PNG veya WEBP seçin; dosya 10 MB'dan küçük olmalı.", "error");
                fileInput.value = ""; preview.hidden = true; return;
            }
            preview.src = URL.createObjectURL(file); preview.hidden = false;
        });
        form.addEventListener("submit", async (event) => {
            event.preventDefault();
            const cleanName = String(form.elements.categoryName.value || "").trim();
            if (!cleanName) { toast("Uyarı", "Kategori adı boş olamaz.", "error"); return; }
            const id = slugify(cleanName);
            if (state.categories.some((category) => category.id === id)) { toast("Uyarı", "Bu kategori zaten mevcut.", "error"); return; }
            const submit = modal.querySelector(".categoryCreateSubmit");
            submit.disabled = true; submit.textContent = "Kaydediliyor...";
            try {
                let image = "";
                const file = fileInput.files?.[0];
                if (file) image = await apiUploadImage(file, `kategori-${id}`);
                const category = { id, name: cleanName, subCategories: [] };
                if (image) category.image = `assets/images/products/${image}`;
                state.categories.push(category);
                renderCategories(); populateCategoryOptions(id);
                toast("Hazır", "Kategori eklendi. Kalıcı hale getirmek için Kategorileri Kaydet'e basın.", "success");
                close();
            } catch (error) {
                console.error(error); toast("Hata", error.message || "Kategori görseli yüklenemedi.", "error");
                submit.disabled = false; submit.textContent = "Kategori ekle";
            }
        });
        form.elements.categoryName.focus();
    }

    function addSubCategoryFromToolbar() {
        if (!state.categories.length) {
            toast("Uyarı", "Önce bir ana kategori oluşturun.", "error");
            return;
        }

        const choices = state.categories.map((category) => `${category.id} (${category.name})`).join("\n");
        const selection = window.prompt(`Alt kategori eklenecek ana kategorinin kodunu girin:\n${choices}`, state.categories[0].id);
        if (selection === null) return;

        const selectedCategory = selection.trim();
        const category = state.categories.find((item) => (
            item.id === selectedCategory || item.name.toLocaleLowerCase("tr-TR") === selectedCategory.toLocaleLowerCase("tr-TR")
        ));

        if (!category) {
            toast("Uyarı", "Geçerli bir ana kategori seçin.", "error");
            return;
        }

        addSubCategory(category.id);
    }

    function addSubCategory(categoryId) {
        const category = state.categories.find((item) => item.id === categoryId);
        if (!category) return;

        const modal = document.createElement("div");
        modal.className = "categoryCreateOverlay";
        modal.innerHTML = `
          <form class="categoryCreateDialog">
            <h2 class="subCategoryModalTitle"></h2>
            <label>Alt kategori adı<input name="subCategoryName" type="text" maxlength="80" required placeholder="Örn. Pilavlar"></label>
            <label>Alt kategori görseli (isteğe bağlı)<input name="subCategoryImage" type="file" accept="image/png,image/jpeg,image/webp"></label>
            <img class="categoryCreatePreview" alt="Görsel önizlemesi" hidden>
            <p class="categoryCreateHint">JPG, PNG veya WEBP; en fazla 10 MB. Görsel seçmezsen varsayılan simge kullanılır.</p>
            <div class="categoryCreateActions"><button type="button" class="categoryCreateCancel">İptal</button><button type="submit" class="categoryCreateSubmit">Alt kategori ekle</button></div>
          </form>`;
        document.body.append(modal);
        const form = modal.querySelector("form");
        modal.querySelector(".subCategoryModalTitle").textContent = `${category.name} — Alt kategori ekle`;
        const fileInput = form.elements.subCategoryImage;
        const preview = modal.querySelector(".categoryCreatePreview");
        const close = () => modal.remove();
        modal.querySelector(".categoryCreateCancel").addEventListener("click", close);
        modal.addEventListener("click", (event) => { if (event.target === modal) close(); });
        fileInput.addEventListener("change", () => {
            const file = fileInput.files?.[0];
            if (!file) { preview.hidden = true; preview.removeAttribute("src"); return; }
            if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 10 * 1024 * 1024) {
                toast("Uyarı", "JPG, PNG veya WEBP seçin; dosya 10 MB'dan küçük olmalı.", "error");
                fileInput.value = ""; preview.hidden = true; return;
            }
            preview.src = URL.createObjectURL(file);
            preview.hidden = false;
        });
        form.addEventListener("submit", async (event) => {
            event.preventDefault();
            const cleanName = String(form.elements.subCategoryName.value || "").trim();
            if (!cleanName) { toast("Uyarı", "Alt kategori adı boş olamaz.", "error"); return; }
            const id = slugify(cleanName);
            if (category.subCategories.includes(id)) {
                toast("Uyarı", "Bu alt kategori zaten mevcut.", "error"); return;
            }
            const submit = modal.querySelector(".categoryCreateSubmit");
            submit.disabled = true; submit.textContent = "Kaydediliyor...";
            try {
                const file = fileInput.files?.[0];
                let image = "";
                if (file) image = await apiUploadImage(file, `alt-kategori-${category.id}-${id}`);
                category.subCategories.push(id);
                category.subCategoryNames = category.subCategoryNames || {};
                category.subCategoryNames[id] = cleanName;
                if (image) {
                    category.subCategoryImages = category.subCategoryImages || {};
                    category.subCategoryImages[id] = `assets/images/products/${image}`;
                }
                renderCategories();
                populateCategoryOptions(categoryId, id);
                toast("Hazır", "Alt kategori eklendi. Kalıcı hale getirmek için Kategorileri Kaydet'e basın.", "success");
                close();
            } catch (error) {
                console.error(error);
                toast("Hata", error.message || "Alt kategori görseli yüklenemedi.", "error");
                submit.disabled = false; submit.textContent = "Alt kategori ekle";
            }
        });
        form.elements.subCategoryName.focus();
    }

    function editSubCategory(categoryId, oldId) {
        const category = state.categories.find((item) => item.id === categoryId);
        if (!category) return;
        const modal = document.createElement("div");
        modal.className = "categoryCreateOverlay";
        modal.innerHTML = `
          <form class="categoryCreateDialog">
            <h2>Alt kategoriyi düzenle</h2>
            <label>Alt kategori adı<input name="subCategoryName" type="text" maxlength="80" required></label>
            <label>Görseli değiştir (isteğe bağlı)<input name="subCategoryImage" type="file" accept="image/png,image/jpeg,image/webp"></label>
            <img class="categoryCreatePreview" alt="Görsel önizlemesi" hidden>
            <p class="categoryCreateHint">Yeni görsel seçmezsen mevcut görsel korunur.</p>
            <div class="categoryCreateActions"><button type="button" class="categoryCreateCancel">İptal</button><button type="submit" class="categoryCreateSubmit">Değişiklikleri kaydet</button></div>
          </form>`;
        document.body.append(modal);
        const form = modal.querySelector("form");
        form.elements.subCategoryName.value = category.subCategoryNames?.[oldId] || oldId;
        const fileInput = form.elements.subCategoryImage;
        const preview = modal.querySelector(".categoryCreatePreview");
        const existingImage = category.subCategoryImages?.[oldId];
        if (existingImage) {
            preview.src = `../${String(existingImage).replace(/^\.\//, "")}`;
            preview.hidden = false;
        }
        const close = () => modal.remove();
        modal.querySelector(".categoryCreateCancel").addEventListener("click", close);
        modal.addEventListener("click", (event) => { if (event.target === modal) close(); });
        fileInput.addEventListener("change", () => {
            const file = fileInput.files?.[0];
            if (!file) return;
            if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 10 * 1024 * 1024) {
                toast("Uyarı", "JPG, PNG veya WEBP seçin; dosya 10 MB'dan küçük olmalı.", "error");
                fileInput.value = ""; return;
            }
            preview.src = URL.createObjectURL(file); preview.hidden = false;
        });
        form.addEventListener("submit", async (event) => {
            event.preventDefault();
            const cleanName = String(form.elements.subCategoryName.value || "").trim();
            if (!cleanName) { toast("Uyarı", "Alt kategori adı boş olamaz.", "error"); return; }
            const duplicateName = category.subCategories.some((id) =>
                id !== oldId &&
                String(category.subCategoryNames?.[id] || id).toLocaleLowerCase("tr-TR") === cleanName.toLocaleLowerCase("tr-TR")
            );
            if (duplicateName) {
                toast("Uyarı", "Bu isimde başka bir alt kategori var.", "error"); return;
            }
            const submit = modal.querySelector(".categoryCreateSubmit");
            submit.disabled = true; submit.textContent = "Kaydediliyor...";
            try {
                const file = fileInput.files?.[0];
                let uploadedPath = "";
                if (file) {
                    const uploaded = await apiUploadImage(file, `alt-kategori-${category.id}-${oldId}`);
                    uploadedPath = `assets/images/products/${uploaded}`;
                }
                // Alt kategori kimliği sabit kalır; yalnızca görünen ad güncellenir.
                category.subCategoryNames = category.subCategoryNames || {};
                category.subCategoryNames[oldId] = cleanName;
                if (uploadedPath) {
                    category.subCategoryImages = category.subCategoryImages || {};
                    category.subCategoryImages[oldId] = uploadedPath;
                }
                renderCategories();
                toast("Hazır", "Alt kategori adı güncellendi. Kalıcı hale getirmek için Kategorileri Kaydet'e basın.", "success");
                close();
            } catch (error) {
                console.error(error);
                toast("Hata", error.message || "Alt kategori güncellenemedi.", "error");
                submit.disabled = false; submit.textContent = "Değişiklikleri kaydet";
            }
        });
    }

    async function deleteCategory(categoryId) {
        const category = state.categories.find((item) => item.id === categoryId);
        if (!category) return;

        const productCount = state.products.filter((product) => product.anaKategori === categoryId).length;
        if (productCount) {
            toast("Uyarı", `Bu kategoride ${productCount} ürün var. Önce ürünleri başka kategoriye taşıyın.`, "error");
            return;
        }

        if (!window.confirm(`“${category.name}” kategorisini silmek istediğinize emin misiniz?`)) return;

        state.categories = state.categories.filter((item) => item.id !== categoryId);
        renderCategories();
        populateCategoryOptions();
        toast("Hazır", "Kategori silindi. Kalıcı hale getirmek için kaydedin.", "success");
    }

    async function deleteSubCategory(categoryId, subCategory) {
        const category = state.categories.find((item) => item.id === categoryId);
        if (!category) return;

        const productCount = state.products.filter((product) => (
            product.anaKategori === categoryId && product.altKategori === subCategory
        )).length;
        if (productCount) {
            toast("Uyarı", `Bu alt kategoride ${productCount} ürün var. Önce ürünleri taşıyın.`, "error");
            return;
        }

        if (!window.confirm(`“${subCategory}” alt kategorisini silmek istediğinize emin misiniz?`)) return;

        category.subCategories = category.subCategories.filter((item) => item !== subCategory);
        renderCategories();
        populateCategoryOptions(categoryId);
        toast("Hazır", "Alt kategori silindi. Kalıcı hale getirmek için kaydedin.", "success");
    }

    function generateCategoriesFromProducts() {
        if (!state.products.length) {
            toast("Uyarı", "Kategori oluşturmak için önce ürün yüklenmelidir.", "error");
            return;
        }

        if (!window.confirm("Ürünlerdeki kategori bilgilerine göre kategori listesi güncellensin mi?")) return;

        const existing = new Map(state.categories.map((category) => [category.id, category.name]));
        const existingCategories = new Map(state.categories.map((category) => [category.id, category]));
        const grouped = new Map();

        state.products.forEach((product) => {
            const categoryId = String(product.anaKategori || "").trim();
            const subCategory = String(product.altKategori || "").trim();
            if (!categoryId) return;

            if (!grouped.has(categoryId)) grouped.set(categoryId, new Set());
            if (subCategory) grouped.get(categoryId).add(subCategory);
        });

        state.categories = [...grouped.entries()].map(([id, subCategories]) => ({
            id,
            name: existing.get(id) || prettifySlug(id),
            subCategories: uniqueStringsPreserveOrder([
                ...(existingCategories.get(id)?.subCategories || []),
                ...subCategories
            ])
        }));

        renderCategories();
        populateCategoryOptions();
        toast("Hazır", "Kategoriler ürün verilerine göre güncellendi. Kaydetmeyi unutmayın.", "success");
    }

    async function saveCategories() {
        const originalLabel = elements.saveCategoriesButton.textContent;

        try {
            setButtonBusy(elements.saveCategoriesButton, "Kaydediliyor...");
            await apiSaveCategories(state.categories);
            toast("Başarılı", "Kategori değişiklikleri kaydedildi.", "success");
        } catch (error) {
            console.error(error);
            toast("Hata", error.message || "Kategoriler kaydedilemedi.", "error");
        } finally {
            restoreButton(elements.saveCategoriesButton, originalLabel);
        }
    }

    function openPage(index) {
        elements.pages.forEach((page, pageIndex) => {
            page?.classList.toggle("hidden", pageIndex !== index);
        });

        elements.menuItems.forEach((item, itemIndex) => {
            const active = itemIndex === index;
            item.classList.toggle("active", active);
            if (active) item.setAttribute("aria-current", "page");
            else item.removeAttribute("aria-current");
        });

        elements.productEditor?.classList.toggle("hidden", index !== 0);
    }

    function showLoading() {
        if (!elements.productList) return;
        const row = document.createElement("tr");
        const cell = document.createElement("td");
        cell.colSpan = 4;
        const loading = document.createElement("div");
        loading.className = "loading";
        const spinner = document.createElement("div");
        spinner.className = "spinner";
        spinner.setAttribute("aria-label", "Yükleniyor");
        spinner.setAttribute("role", "status");
        loading.append(spinner);
        cell.append(loading);
        row.append(cell);
        elements.productList.replaceChildren(row);
    }

    function toast(title, message, type = "success") {
        document.querySelector(".toast")?.remove();

        const notification = document.createElement("div");
        notification.className = `toast ${type}`;
        notification.setAttribute("role", type === "error" ? "alert" : "status");
        const heading = document.createElement("h4");
        heading.textContent = title;
        const paragraph = document.createElement("p");
        paragraph.textContent = message;
        notification.append(heading, paragraph);
        document.body.append(notification);
        window.setTimeout(() => notification.remove(), 3500);
    }

    function createButton(text, className, handler) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = className;
        button.textContent = text;
        button.addEventListener("click", handler);
        return button;
    }

    function createOption(value, text) {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = text;
        return option;
    }

    function categoryName(categoryId) {
        return state.categories.find((category) => category.id === categoryId)?.name || prettifySlug(categoryId);
    }

    function imageUrl(fileName) {
        const cleanName = String(fileName || "").replace(/^images\//, "");
        return cleanName ? `../assets/images/products/${cleanName}` : DEFAULT_IMAGE;
    }

    function commaSeparatedValues(value) {
        return String(value || "")
            .split(/[\r\n,]+/)
            .map((item) => item.trim())
            .filter(Boolean);
    }

    function uniqueStrings(values) {
        return [...new Set(values.map((value) => String(value).trim()).filter(Boolean))].sort(localeCompare);
    }

    function uniqueStringsPreserveOrder(values) {
        return [...new Set(values.map((value) => String(value).trim()).filter(Boolean))];
    }

    function normaliseSearch(value) {
        return String(value).toLocaleLowerCase("tr-TR").trim();
    }

    function prettifySlug(value) {
        return String(value || "")
            .replace(/[-_]/g, " ")
            .replace(/\b\w/g, (letter) => letter.toLocaleUpperCase("tr-TR"));
    }

    function slugify(value) {
        return String(value)
            .toLocaleLowerCase("tr-TR")
            .replace(/ı/g, "i")
            .replace(/ş/g, "s")
            .replace(/ğ/g, "g")
            .replace(/ü/g, "u")
            .replace(/ö/g, "o")
            .replace(/ç/g, "c")
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-+|-+$/g, "");
    }

    function formatPrice(value) {
        return new Intl.NumberFormat("tr-TR", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        }).format(Number(value) || 0);
    }

    function createId() {
        if (window.crypto?.randomUUID) return window.crypto.randomUUID();
        return `id-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    }

    function localeCompare(first, second) {
        return first.localeCompare(second, "tr-TR");
    }

    function setButtonBusy(button, label) {
        if (!button) return;
        button.disabled = true;
        button.textContent = label;
    }

    function restoreButton(button, label) {
        if (!button) return;
        button.disabled = false;
        button.textContent = label;
    }
})();
